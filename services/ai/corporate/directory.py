"""Find employers without AI: Wikidata names firms by city, their own site names the careers page."""

import json
import random
import re
import urllib.parse
import urllib.request

from services.ai.corporate import rotation
from services.ai.corporate.pages import download, parse_page

# Wikidata asks automated clients to name themselves.
AGENT = "HodivoBot/1.0 (https://hodivo.app)"
TRIES = 12  # home pages opened per city, so one city cannot take the whole run
# What a careers link is called, in the languages of the listed countries.
CAREERS = re.compile(r"career|jobs?\b|join[- ]?us|work[- ]with[- ]us|vacanc|vacature|karriere|carri[eè]re|emploi|recrut|"
                     r"lavora|posizioni|empleo|trabaj|carreira|vagas|kariera|praca|jobb|採用|招聘|채용", re.I)

# Wikidata marks "NL" as outdated on the country Dutch cities point to, so it is named outright.
COUNTRY_ITEMS = {"NL": "wd:Q55"}


def companies(country, city, request=None):
    """(name, website) for firms headquartered in the city. City and country are our own lists' words."""
    item = COUNTRY_ITEMS.get(country)
    where = f"VALUES ?country {{ {item} }}" if item else f'?country wdt:P297 "{country}".'
    query = (f'SELECT DISTINCT ?cLabel ?site WHERE {{ {where} '
             f'?city rdfs:label "{city}"@en; wdt:P17 ?country. ?c wdt:P159 ?city; wdt:P856 ?site; wdt:P452 ?industry. '
             'FILTER NOT EXISTS { ?c wdt:P576 ?closed } '
             'SERVICE wikibase:label { bd:serviceParam wikibase:language "en". } } LIMIT 2000')
    url = "https://query.wikidata.org/sparql?" + urllib.parse.urlencode({"query": query, "format": "json"})
    if request is None:
        with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": AGENT}), timeout=70) as response:
            body = response.read()
    else:
        body = request(url)
    return [(row["cLabel"]["value"], row["site"]["value"]) for row in json.loads(body)["results"]["bindings"]]


def careers_link(site, fetch=download):
    """The careers address the firm's own home page links to, or None."""
    html, url = fetch(site["careersUrl"], site["domains"])
    for label, link in parse_page(html, url, site["domains"])[1]:
        if CAREERS.search(label) or CAREERS.search(urllib.parse.urlsplit(link).path):
            return link
    return None


def find(country, city, known, limit, listed=companies, fetch=download, verify=rotation.confirm,
         entry=rotation.to_company, shuffle=random.shuffle):
    """Up to `limit` new employers, checked the same way as the AI's suggestions."""
    seen = {(urllib.parse.urlsplit(url).hostname or "").removeprefix("www.") for url in known}
    rows = listed(country, city)
    shuffle(rows)  # a different sample each time, so the whole list is reached over many runs
    found, tried = [], 0
    for name, website in rows:
        if len(found) == limit or tried == TRIES:
            break
        # A name that does not match its web address would be refused later anyway.
        site = entry(name, re.sub(r"^http://", "https://", website))
        if not site or site["domains"][0] in seen or not rotation.alike(name, rotation.domain_label(site["domains"][0])):
            continue
        seen.add(site["domains"][0])
        tried += 1
        try:
            link = careers_link(site, fetch)
        except Exception:
            continue
        company = link and entry(name, link)
        confirmed = company and company["careersUrl"] not in known and verify(company)
        if confirmed:
            found.append(confirmed)
    return found
