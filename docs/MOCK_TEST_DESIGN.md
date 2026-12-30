# Mock test design

Stage 5 keeps the existing practice behavior and uses the site's shared colors,
surfaces and controls. Cards group each choice; the question palette becomes a
second pane only when there is enough width and height. Palette controls and
several practice actions use a 48px minimum height; other controls retain the
site's standard sizing. Guest overview details and actions use the same visual
language as practice cards.

Research used:

- [Android adaptive layouts](https://developer.android.com/develop/ui/compose/layouts/adaptive/use-window-size-classes): adapt the palette to the available screen space.
- [Android accessibility](https://developer.android.com/guide/topics/ui/accessibility/apps): make interactive targets easier to touch.
- [Apple layout guidance](https://developer.apple.com/tutorials/data/design/human-interface-guidelines/layout.json): establish a clear visual hierarchy.
- [web.dev on CLS](https://web.dev/articles/cls): preserve the existing sized loading placeholders.

These sources inform the visual choices; they do not establish that every screen
or accessibility criterion has passed. Verify the actual UI in both themes and
at phone, tablet and desktop sizes.
