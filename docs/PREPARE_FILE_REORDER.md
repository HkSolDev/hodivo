# Prepare a file: reordering photos

Status on 31 December 2026: buttons, mouse, press-and-hold and keyboard
reordering, and adding photos to the list, are committed locally (not pushed). Not yet tried on a real iPhone or
Android phone.

## What the user can do

| Device   | Drag                              | Scroll            | Without dragging |
| -------- | --------------------------------- | ----------------- | ---------------- |
| Phone    | Press and hold a photo, then move | Swipe normally    | Move buttons     |
| Mouse    | Click and move a photo            | Wheel or trackpad | Move buttons     |
| Keyboard | Focus, Space, arrow keys, Space   | As usual          | Move buttons     |

## How hold-and-drag tells a swipe from a drag

dnd-kit's touch sensor waits for a short hold (start with 250 ms). If the finger
moves more than a few pixels (start with 8) before then, it is a swipe and the
page scrolls. The mouse sensor starts after a small movement, so a click stays a
click. These are starting values: tune them on real phones.

On iPhone, a long press on an image can open the system menu or select text, so
the draggable photo must turn both off.

## Look

- Grid of large thumbnails with a page number on each (proposed).
- The held photo lifts slightly and the others slide to make room.
- Controls at least 44 px, using the existing button styles and dark mode.
- Little or no animation when the device asks for reduced motion.

## Folder

    app/tools/prepare-file/image-order/
      image-order.tsx          the list and the drag setup
      sortable-page.tsx        one photo
      thumbnail.tsx            the preview image
      image-order.module.css   styles for this feature only
    lib/prepare-file/reorder.ts   pure move logic, with tests

The component takes only `files` and `onChange`, so it can be reused. It moves
to a shared folder when a second screen needs it.

## Comments

Explain why, where it is not obvious (hold delay, keys, `aria-disabled`).
Do not describe what each line does.

## Done when

- Drag works with mouse, touch and keyboard; swiping still scrolls.
- The PDF pages follow the new order.
- Single-photo and PDF compression behave as before.
- Tested on a real iPhone and an Android phone.
- Download size measured before and after adding dnd-kit.

## Interview answers to practise

1. Why hold to drag? So the same finger can still scroll.
2. Why keep buttons? Some people cannot drag.
3. Why a library? Touch and keyboard support are hard to get right.
4. Who owns the order? Our state; dnd-kit only reports the drag.

## Ideas and order (31 December 2026)

With several photos, the user chooses the output:

- **One PDF:** all photos as pages; the limit applies to the whole PDF.
- **Smaller photos:** one JPG each, keeping width and height or using a chosen
  size; the limit applies to each photo.
- **Separate PDFs:** one per photo (proposed).

| Order | Work                                                | You learn                       |
| ----- | --------------------------------------------------- | ------------------------------- |
| 1     | Press-and-hold drag, keyboard drag                  | Touch events, accessibility     |
| 2     | Add photos without replacing; drop adds to the end  | State updates, file drop        |
| 3     | The output choice above, working well for 20 photos | Memory, batch work              |
| 4     | Full-screen preview of each photo and PDF page      | Blob URLs, dialogs              |
| 5     | Crop by hand, then auto-crop                        | Canvas, edge detection, scoring |
| 6     | Join several photos into one image                  | Canvas layout                   |

Sign-in: proposed to keep every file operation free without it (not decided).

Asked for on 31 December 2026, not built:

- A remove (×) button on each photo. Built.
- Click a photo, or the PDF, to preview it at the chosen size (step 4).
- Choose between one PDF and smaller JPGs for many photos (step 3). Built.
- Preview (step 4): tap a photo, or View full screen; scroll PDF pages or move
  between smaller photos, zoom, drag the size slider and tap Done. Built.
- Crop inside that preview (step 5): rectangle by hand, one photo at a time, with
  Reset. Built.
- Auto-crop (scanic, default detector, on the device): one photo moves the box,
  new photos are cut automatically (on by default, in
  parallel workers) with an off switch and Undo. It fits a rectangle around the found
  corners. Straightening a tilted page: not built. Tested only on drawn samples.
- Download names start with `HODIVO_`. Built.

Later: drop a new photo at an exact position (desktop only).

### Current limits with many photos (read from the code, not measured)

- `prepare.ts` opens every photo at full size at the same time.
- `pdf.ts` shares 20 million pixels between pages: the longest side is 1600 px
  for up to 7 photos, 1000 px for 20 and 447 px for 100.
- Total input is capped at 50 MB.

## Shrinking several photos (31 December 2026)

Workers: half the processor cores, at most 2 on touch devices, 4 otherwise, 1
with 2 GB of memory or less. Without `OffscreenCanvas`, or at 30 KB or less, the
page does it one photo at a time.

Timed in Chrome on a 10-core Mac, 20 photos of 4000 × 3000, limit 200 KB:

| Method              | Time  |
| ------------------- | ----- |
| Page, one at a time | 6.4 s |
| 1 worker            | 5.9 s |
| 2 workers           | 3.4 s |
| 4 workers           | 2.4 s |

Not measured: any real phone, or memory use.

Auto-crop model: once the page has loaded and is idle, scanic's ML model (1.74 MB,
MIT) is fetched in the background from our own site, unless the browser reports
data saving or a slow connection. Photos use edge detection until it arrives.

**Cache rule:** everything under the versioned tool folder (`vendorRoot`),
including the model, is cached for 1 year and marked `immutable`. Never replace
a file in place: use a new folder or file name. The model must match the scanic
version, so update both together and re-apply `patches/scanic@2.0.0.patch`.
When scanic reports "no page" the photo is left alone; edge detection runs only
if the model cannot run, as it wrongly finds pages in colourful pictures.

**Cut-off 0.95**, chosen on 31 December 2026 from drawn samples (108 pages, 60
non-documents). People check the result in the preview and can Undo.

| Cut-off  | Pages cut well | Pages cut badly | Pages left alone | Non-documents cut |
| -------- | -------------- | --------------- | ---------------- | ----------------- |
| 0.5      | 100            | 8               | 0                | 7                 |
| 0.9      | 99             | 8               | 1                | 2                 |
| **0.95** | 98             | 8               | 2                | 1                 |
| 0.98     | 96             | 7               | 5                | 0                 |

## Joining photos (step 6)

**Join photos** (2 or more) makes one JPG: top and bottom, side by side, or ID
card size (2 or 3 photos on an A4 page; about true size when printed to fill
A4, not guaranteed). Each choice has a "?" help tip (`components/ui/help-tip`). The layout starts from the photos' shapes, and card-shaped photos only get
a hint. Not built: straightening tilted photos, PDF output for a joined page.
