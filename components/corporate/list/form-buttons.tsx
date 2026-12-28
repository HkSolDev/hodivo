'use client';

// The form only remounts when the address changes, so an unchanged search would
// leave the panel open. Invalid input keeps it open to show the message.
export function ShowJobsButton() {
  return (
    <button
      type="submit"
      className="corp-button corp-popover-apply"
      onClick={(event) => {
        const button = event.currentTarget;
        if (button.form?.checkValidity())
          button.closest<HTMLElement>('[popover]')?.hidePopover();
      }}
    >
      Show jobs
    </button>
  );
}

// next/form leaves out the pressed button, so the choice is put into the panel's
// work mode ticks. Without JavaScript the button's own "mode" value is sent.
export function ModeButtons({
  options,
  active,
}: {
  options: [string, string][];
  active: string;
}) {
  return (
    <nav className="corp-mode-bar" aria-label="Work mode">
      {options.map(([value, text]) => (
        <button
          key={value}
          type="submit"
          name="mode"
          value={value}
          className="corp-mode-button"
          aria-current={active === value ? 'true' : undefined}
          onClick={(event) =>
            event.currentTarget.form
              ?.querySelectorAll<HTMLInputElement>('input[name=workMode]')
              .forEach((box) => (box.checked = box.value === value))
          }
        >
          {text}
        </button>
      ))}
    </nav>
  );
}

// Picking a country searches at once; the panel's filters still wait for "Show
// jobs", so several can be picked. The hint warns screen reader users first
// (WCAG 3.2.2), and without JavaScript the Search button still sends it.
export function CountrySelect({
  value,
  options,
}: {
  value: string;
  options: [string, string][];
}) {
  return (
    <>
      <select
        name="country"
        defaultValue={value}
        aria-label="Country"
        aria-describedby="corp-country-hint"
        onChange={(event) => event.currentTarget.form?.requestSubmit()}
      >
        <option value="">All countries</option>
        {options.map(([code, name]) => (
          <option key={code} value={code}>
            {name}
          </option>
        ))}
      </select>
      <span id="corp-country-hint" className="sr-only">
        Results update when you pick a country.
      </span>
    </>
  );
}
