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
