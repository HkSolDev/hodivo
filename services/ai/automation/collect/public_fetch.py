"""Fetches untrusted URLs, connecting only to checked public addresses on every hop."""

import contextlib
import http.client
import ipaddress
import re
import socket
import ssl
import threading
import time
import urllib.parse

UA = "Mozilla/5.0 (compatible; HodivoTrialBot/1.0)"
MAX_BYTES = 15 * 1024 * 1024
REDIRECTS = {301, 302, 303, 307, 308}
# A socket timeout restarts with every byte, so a trickling server needs a limit on the whole fetch.
DEADLINE = 120
DNS_LABEL = re.compile(r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?")
INVALID_URL = re.compile(r'[^!-~]|["<>\\^`{|}]|%(?![0-9a-fA-F]{2})')
IPV6_UNICAST = ipaddress.ip_network("2000::/3")
IPV6_TRANSITION = (ipaddress.ip_network("2001::/32"), ipaddress.ip_network("2002::/16"))


def web_url(url):
    if not isinstance(url, str) or INVALID_URL.search(url):
        return None
    try:
        parsed = urllib.parse.urlsplit(url)
        host, port = parsed.hostname, parsed.port
        if (parsed.scheme not in ("http", "https") or not host or parsed.username is not None
                or parsed.netloc.endswith(":") or port == 0):
            return None
        if parsed.netloc.startswith("["):
            if "%" in host or not re.fullmatch(r"\[[0-9a-fA-F:.]+\](?::[0-9]+)?", parsed.netloc):
                return None
        elif len(host) > 253 or not all(DNS_LABEL.fullmatch(label) for label in host.split(".")):
            return None
        return parsed
    except ValueError:
        return None


def https_url(url):
    parsed = web_url(url)
    return parsed if parsed and parsed.scheme == "https" else None


def joined_url(base, location):
    if not isinstance(location, str) or not location or INVALID_URL.search(location):
        return None
    try:
        if urllib.parse.urlsplit(location).scheme:
            return location if web_url(location) else None
        if location.startswith("//"):
            url = urllib.parse.urlsplit(base).scheme + ":" + location
            return url if web_url(url) else None
        url = urllib.parse.urljoin(base, location)
    except ValueError:
        return None
    return url if web_url(url) else None


def public_address(address):
    ip = ipaddress.ip_address(address)
    if isinstance(ip, ipaddress.IPv6Address):
        if ip.ipv4_mapped:
            return public_address(ip.ipv4_mapped)
        # Transition addresses can embed an IPv4 destination.
        if ip not in IPV6_UNICAST or any(ip in network for network in IPV6_TRANSITION):
            return False
    return ip.is_global and not ip.is_multicast and not ip.is_reserved


def public_addresses(host, port):
    """The host's addresses, only if every one of them is on the public internet; otherwise None."""
    try:
        addresses = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
        if addresses and all(public_address(answer[4][0]) for answer in addresses):
            return addresses
    except (OSError, ValueError):
        pass
    return None


def connect_checked(addresses, timeout):
    last_error = None
    for family, kind, protocol, _, address in addresses:
        sock = socket.socket(family, kind, protocol)
        try:
            sock.settimeout(timeout)
            sock.connect(address)
            return sock
        except OSError as error:
            sock.close()
            last_error = error
    raise OSError("could not connect to a checked address") from last_error


class PinnedHTTPConnection(http.client.HTTPConnection):
    def __init__(self, host, port, addresses):
        super().__init__(host, port, timeout=25)
        self.addresses = addresses

    def connect(self):
        self.sock = connect_checked(self.addresses, self.timeout)


class PinnedHTTPSConnection(http.client.HTTPSConnection):
    def __init__(self, host, port, addresses):
        super().__init__(host, port, timeout=25, context=ssl.create_default_context())
        self.addresses = addresses

    def connect(self):
        # Keep the URL hostname for TLS while connecting to a checked sockaddr.
        self.sock = self._context.wrap_socket(connect_checked(self.addresses, self.timeout), server_hostname=self.host)


def fetch(url, *, read_body=True, max_bytes=None, statuses=None):
    """Return the final URL and its bounded body, or None.

    With read_body=False a public link that errors or refuses the bot is still returned: government
    sites often do, and only a private or unresolvable address disqualifies it.
    """
    max_bytes = max_bytes or MAX_BYTES
    deadline, expired = time.monotonic() + DEADLINE, threading.Event()

    def cut(sock):
        expired.set()
        with contextlib.suppress(OSError):
            sock.shutdown(socket.SHUT_RDWR)

    for _ in range(4):
        parsed = web_url(url)
        if parsed is None:
            return None
        secure = parsed.scheme == "https"
        host, port = parsed.hostname, parsed.port or (443 if secure else 80)
        addresses = public_addresses(host, port)
        if not addresses:
            return None
        try:
            connection = (PinnedHTTPSConnection if secure else PinnedHTTPConnection)(host, port, addresses)
            try:
                target = urllib.parse.urlunsplit(("", "", parsed.path or "/", parsed.query, ""))
                connection.request("GET", target, headers={"User-Agent": UA})
                watch = threading.Timer(max(deadline - time.monotonic(), 0), cut, [connection.sock])
                watch.daemon = True
                watch.start()
                try:
                    with connection.getresponse() as response:
                        if response.status in REDIRECTS:
                            url = joined_url(url, response.getheader("Location"))
                            continue
                        if statuses is not None:
                            statuses.append(response.status)
                        if not 200 <= response.status < 300:
                            return None if read_body else (url, b"")
                        body = response.read(max_bytes + 1) if read_body else b""
                        return (url, body) if len(body) <= max_bytes and not expired.is_set() else None
                finally:
                    watch.cancel()
            finally:
                connection.close()
        except (OSError, ValueError, http.client.HTTPException):
            return None if read_body else (url, b"")
    return None
