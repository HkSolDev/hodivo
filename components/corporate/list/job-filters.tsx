import Form from 'next/form';
import Link from 'next/link';
import { countryName, label } from '@/lib/corporate/format';
import type { CorporateFilters } from '@/lib/corporate/types';
import { JOB_TYPES, WORK_MODES } from '@/src/lib/corporate-jobs/job-types';
import { Icon } from '../shared/icons';
import { ModeButtons, ShowJobsButton } from './form-buttons';

type Option = [value: string, text: string];

const PANEL_ID = 'corp-filters';
const TITLE_ID = 'corp-filters-title';
const POSTED: Option[] = [
  ['1', 'Last 24 hours'],
  ['3', 'Last 3 days'],
  ['7', 'Last 7 days'],
];
const asChips = (values: readonly string[]): Option[] =>
  values.map((v) => [v.toLowerCase(), label(v)]);
const WORK_MODE_CHIPS = asChips(WORK_MODES);
const JOB_TYPE_CHIPS = asChips(JOB_TYPES);
const VISA: Option[] = [['true', 'Visa sponsored']];

// A GET form (next/form, so the skeleton shows): works without JavaScript,
// every search has a link, and the native popover handles Escape and focus.
export function CorporateJobFilters({
  filters,
  query,
}: {
  filters: CorporateFilters;
  query: URLSearchParams;
}) {
  const country = query.get('country') ?? '';
  const countries: Option[] = [
    ...new Set(filters.places.map((p) => p.countryCode)),
  ].map((code) => [code, countryName(code)]);
  const cities: Option[] = [
    ...new Set(
      filters.places
        .filter((p) => !country || p.countryCode === country)
        .flatMap((p) => p.city ?? []),
    ),
  ].map((c) => [c, c]);
  const chosen = (n: string) => query.get(n)?.split(',').filter(Boolean) ?? [];
  const workMode = query.get('workMode') ?? '';
  const modeButtons: Option[] = [['', 'All'], ...WORK_MODE_CHIPS];
  const workModes = chosen('workMode');
  const jobTypes = chosen('type');
  const field = query.get('field') ?? '';
  const city = query.get('city') ?? '';
  const role = query.get('role') ?? '';
  const days = query.get('days') ?? '';
  const experience = query.get('experience') ?? '';
  const visa = query.get('visa') === 'true';
  const activeCount =
    [field, city, role, days, experience].filter(Boolean).length +
    workModes.length +
    jobTypes.length +
    (visa ? 1 : 0);
  const selects: [string, string, string, string, Option[]][] = [
    [
      'field',
      'Field',
      'All fields',
      field,
      filters.fields.map((f) => [f.field, label(f.field)]),
    ],
    ['city', 'City', 'All cities', city, cities],
    [
      'role',
      'Role',
      'All roles',
      role,
      filters.roles.map((r) => [r.slug, r.name]),
    ],
    ['days', 'Posted', 'Any time', days, POSTED],
  ];
  const groups: [string, string, Option[], string[]][] = [
    ['workMode', 'Work mode', WORK_MODE_CHIPS, workModes],
    ['type', 'Job type', JOB_TYPE_CHIPS, jobTypes],
    ['visa', 'Visa', VISA, visa ? ['true'] : []],
  ];

  return (
    <div className="corp-search">
      {/* The key resets controls and closes the popover when the URL changes. */}
      <Form key={String(query)} action="/corporate/jobs">
        <div className="corp-search-bar">
          <div className="corp-search-box">
            <input
              type="search"
              name="q"
              maxLength={100}
              defaultValue={query.get('q') ?? ''}
              placeholder="Search role, skill, or company"
              aria-label="Search by role, skill or company"
            />
            <button
              type="submit"
              className="corp-search-submit"
              aria-label="Search"
            >
              <Icon name="search" />
            </button>
          </div>
          <div className="corp-search-actions">
            <div className="corp-search-country">
              <Icon name="globe" className="corp-icon corp-input-icon" />
              <select
                name="country"
                defaultValue={country}
                aria-label="Country"
              >
                <option value="">All countries</option>
                {countries.map(([code, name]) => (
                  <option key={code} value={code}>
                    {name}
                  </option>
                ))}
              </select>
              <Icon
                name="chevron"
                size={16}
                className="corp-icon corp-chevron"
              />
            </div>
            <button
              type="button"
              className="corp-filter-trigger"
              data-active={activeCount > 0}
              popoverTarget={PANEL_ID}
            >
              <Icon name="sliders" size={16} />
              <span>Filters</span>
              {activeCount > 0 && (
                <span className="corp-filter-badge">
                  <span aria-hidden="true">{activeCount}</span>
                  <span className="sr-only"> active</span>
                </span>
              )}
            </button>
          </div>
        </div>

        <ModeButtons options={modeButtons} active={workMode} />

        <div
          id={PANEL_ID}
          popover="auto"
          className="corp-popover"
          role="dialog"
          aria-labelledby={TITLE_ID}
        >
          <div className="corp-popover-header">
            <h2 id={TITLE_ID}>Filters</h2>
            <button
              type="button"
              className="corp-popover-close"
              popoverTarget={PANEL_ID}
              popoverTargetAction="hide"
              aria-label="Close filters"
            >
              <Icon name="close" />
            </button>
          </div>
          <div className="corp-popover-body">
            <div className="corp-filter-grid">
              {selects.map(([name, title, empty, value, options]) => (
                <div key={name} className="corp-filter-field">
                  <label htmlFor={`corp-${name}`}>{title}</label>
                  <div className="corp-select-wrap">
                    <select
                      id={`corp-${name}`}
                      name={name}
                      defaultValue={value}
                    >
                      <option value="">{empty}</option>
                      {options.map(([v, text]) => (
                        <option key={v} value={v}>
                          {text}
                        </option>
                      ))}
                    </select>
                    <Icon
                      name="chevron"
                      size={16}
                      className="corp-icon corp-chevron"
                    />
                  </div>
                </div>
              ))}
              <div className="corp-filter-field corp-filter-experience">
                <label htmlFor="corp-experience">Experience (years)</label>
                <input
                  id="corp-experience"
                  type="number"
                  name="experience"
                  min={0}
                  max={60}
                  placeholder="Any"
                  defaultValue={experience}
                />
              </div>
            </div>
            {groups.map(([name, title, items, selected]) => (
              <fieldset key={name} className="corp-chip-group">
                <legend>{title}</legend>
                <div className="corp-chip-list">
                  {items.map(([value, text]) => (
                    <label key={value} className="corp-chip">
                      <input
                        type="checkbox"
                        name={name}
                        value={value}
                        defaultChecked={selected.includes(value)}
                      />
                      <span>{text}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
            ))}
          </div>
          <div className="corp-popover-footer">
            {/* "country=" keeps the guessed country from coming back. */}
            <Link
              href="/corporate/jobs?country="
              className="corp-button corp-button-quiet"
            >
              Clear all
            </Link>
            <ShowJobsButton />
          </div>
        </div>
      </Form>
    </div>
  );
}
