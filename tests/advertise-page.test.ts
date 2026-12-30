import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

test('advertising sample renders three contextual placement previews without an ad embed', async () => {
  const { default: AdvertisePage, metadata } =
    await import('../app/advertise/page');
  const html = renderToStaticMarkup(createElement(AdvertisePage));
  assert.match(html, /<h1>Advertise on Hodivo<\/h1>/);
  const header = html.split('</header>')[0];
  assert.match(header, /href="\/advertise\/new"[^>]*>Create an ad<\/a>/);
  assert.doesNotMatch(header, /mailto:|Privacy policy|Advertising terms/);
  assert.doesNotMatch(html, /facebook\.com\/profile\.php/);
  assert.match(html, /Create an ad.*Between exam results/);
  assert.match(html, /Launch your ad on Hodivo/);
  assert.match(html, /<dialog[^>]*aria-labelledby="[^"]+"/);
  assert.match(
    html,
    /<button[^>]*><svg[^>]*aria-hidden="true"[^>]*>.*<\/svg>Continue with Google<\/button>/,
  );
  assert.match(html, /Records Assistant.*Study Planner.*Library Clerk/);
  assert.equal(
    (html.match(/aria-label="Sample advertisement"/g) ?? []).length,
    3,
  );
  assert.match(html, /Before the footer on Papers/);
  assert.match(html, /On a job detail page/);
  assert.match(html, /study-planner-sample\.webp/);
  assert.match(
    html,
    /media="\(min-width: 760px\)" srcSet="\/study-planner-sidebar\.webp"/i,
  );
  assert.match(
    html,
    /media="\(min-width: 760px\)" srcSet="\/study-planner-papers\.webp"/i,
  );
  assert.doesNotMatch(html, /<script|<iframe|adsbygoogle|<form/);
  assert.equal(metadata.alternates?.canonical, 'https://hodivo.app/advertise');
});

test('footer links to the advertising policy and Terms carries the paid campaign contact', async () => {
  const { Footer } = await import('../components/layout/footer');
  const { default: TermsPage } = await import('../app/terms/page');
  const footer = renderToStaticMarkup(createElement(Footer));
  const terms = renderToStaticMarkup(createElement(TermsPage));
  assert.match(
    footer,
    /href="\/terms#advertising"[^>]*><span>Advertising policy<\/span><\/a>/,
  );
  assert.match(
    terms.split('id="advertising"')[1],
    /no\s+pre-launch review queue[\s\S]*href="mailto:contact@hodivo\.app\?subject=[^"]+">contact@hodivo\.app<\/a>/,
  );
});

test('the editor is noindex and shows a sign-in action before exposing ad fields', async () => {
  const { default: EditorPage, metadata } =
    await import('../app/advertise/new/page');
  const html = renderToStaticMarkup(
    await EditorPage({ searchParams: Promise.resolve({}) }),
  );
  assert.match(html, /Create an ad/);
  assert.match(
    html,
    /class="button button-secondary" href="\/advertise\/my-ads">My ads/,
  );
  assert.doesNotMatch(html, /Business name|Destination link|Headline/);
  assert.equal(metadata.robots?.index, false);
});

test('ad size config and validators enforce limits, HTTPS URLs, and image types', async () => {
  const {
    AD_SIZES,
    validateHeadline,
    validateDestinationUrl,
    extractHostname,
    validateDescription,
    validateBusinessName,
    validateImageFile,
    resolvePreviewArtwork,
  } = await import('../lib/advertise/ad-sizes');

  assert.equal(AD_SIZES.length, 3);
  assert.deepEqual(
    AD_SIZES.map((size) => size.id),
    ['tall', 'compact', 'wide'],
  );
  assert.match(AD_SIZES[0].specLabel, /6:5/);
  assert.match(AD_SIZES[0].specLabel, /600/);
  assert.equal(AD_SIZES[1].artworkHeightPx, 96);
  assert.equal(AD_SIZES[2].artworkHeightPx, 96);
  assert.ok(AD_SIZES[2].previewMaxWidthPx > AD_SIZES[1].previewMaxWidthPx);

  assert.ok(validateHeadline('').length > 0);
  assert.ok(validateHeadline('a'.repeat(71)).length > 0);
  assert.equal(validateHeadline('a'.repeat(70)), '');

  assert.ok(validateDestinationUrl('').length > 0);
  assert.ok(validateDestinationUrl('http://example.com').length > 0);
  assert.ok(validateDestinationUrl('https://').length > 0);
  assert.equal(validateDestinationUrl('https://hodivo.app/exams?q=1'), '');
  assert.equal(extractHostname('https://hodivo.app/exams?q=1'), 'hodivo.app');
  assert.equal(extractHostname('http://hodivo.app'), '');

  assert.equal(validateDescription(''), '');
  assert.ok(validateDescription('d'.repeat(141)).length > 0);
  assert.equal(validateDescription('d'.repeat(140)), '');

  assert.equal(validateBusinessName(''), '');
  assert.ok(validateBusinessName('b'.repeat(41)).length > 0);
  assert.equal(validateBusinessName('b'.repeat(40)), '');

  assert.equal(validateImageFile({ type: 'image/png' }), '');
  assert.equal(validateImageFile({ type: 'image/jpeg' }), '');
  assert.equal(validateImageFile({ type: 'image/webp' }), '');
  assert.ok(validateImageFile({ type: 'image/gif' }).length > 0);
  assert.ok(validateImageFile({ type: 'image/svg+xml' }).length > 0);

  const tallOnly = {
    tall: { url: 'blob:tall', name: 'tall.png' },
    compact: null,
    wide: null,
  };
  assert.deepEqual(resolvePreviewArtwork('tall', tallOnly), {
    url: 'blob:tall',
    sourceSizeId: 'tall',
    sourceLabel: 'Tall card',
    isFallback: false,
  });
  assert.deepEqual(resolvePreviewArtwork('wide', tallOnly), {
    url: 'blob:tall',
    sourceSizeId: 'tall',
    sourceLabel: 'Tall card',
    isFallback: true,
  });
  assert.equal(
    resolvePreviewArtwork('tall', { tall: null, compact: null, wide: null }),
    null,
  );
});

test('preview card renders image and text modes without navigation and offers Use this size when unselected', async () => {
  const { AdPreviewCard } =
    await import('../app/advertise/new/ad-preview-card');
  const { AD_SIZES } = await import('../lib/advertise/ad-sizes');

  const imageHtml = renderToStaticMarkup(
    createElement(AdPreviewCard, {
      size: AD_SIZES[2],
      format: 'image',
      headline: 'Mock tests for SSC CGL',
      description: 'Practice full-length papers with instant scoring.',
      businessName: 'ExamPrep Co',
      destinationHostname: 'examprep.example',
      artwork: {
        url: 'blob:tall',
        sourceSizeId: 'tall',
        sourceLabel: 'Tall card',
        isFallback: true,
      },
      isSelected: false,
      onUseSize: () => {},
    }),
  );

  assert.match(imageHtml, /Sponsored/);
  // The preview must never be able to post a billable click.
  assert.doesNotMatch(imageHtml, /<form|ad-delivery\/click/);
  // It sits inside the editor form, so its button must not submit that either.
  assert.match(imageHtml, /type="button" disabled=""[^>]*>Learn more/);
  assert.match(imageHtml, /Mock tests for SSC CGL/);
  assert.match(imageHtml, /Practice full-length papers/);
  assert.match(imageHtml, /ExamPrep Co/);
  assert.match(imageHtml, /examprep\.example/);
  assert.match(imageHtml, /src="blob:tall"/);
  assert.match(imageHtml, /Showing your .*Tall card.* image/);
  assert.match(imageHtml, /Use this size/);
  assert.doesNotMatch(imageHtml, /<a[\s>]/);

  const textHtml = renderToStaticMarkup(
    createElement(AdPreviewCard, {
      size: AD_SIZES[1],
      format: 'text',
      headline: 'Daily Current Affairs Digest',
      description: '',
      businessName: '',
      destinationHostname: 'digest.example',
      artwork: null,
      isSelected: true,
      onUseSize: () => {},
    }),
  );

  assert.match(textHtml, /Sponsored/);
  assert.match(textHtml, /Daily Current Affairs Digest/);
  assert.match(textHtml, /digest\.example/);
  assert.doesNotMatch(textHtml, /<img[\s>]/);
  assert.doesNotMatch(textHtml, /<a[\s>]/);
  assert.doesNotMatch(textHtml, /Use this size/);
});

test('creative upload field supports PNG/JPEG/WebP, replace/remove actions, and errors', async () => {
  const { CreativeUploadField } =
    await import('../app/advertise/new/creative-upload-field');
  const { AD_SIZES } = await import('../lib/advertise/ad-sizes');

  const html = renderToStaticMarkup(
    createElement(CreativeUploadField, {
      size: AD_SIZES[0],
      upload: { url: 'blob:tall-preview', name: 'banner.webp' },
      error: 'Choose a PNG, JPEG, or WebP image.',
      onSelectFile: () => {},
      onRemove: () => {},
    }),
  );

  assert.match(html, /accept="image\/png,image\/jpeg,image\/webp"/);
  assert.match(html, /banner\.webp/);
  assert.match(html, /Replace/);
  assert.match(html, /Remove/);
  assert.match(html, /role="alert"[^>]*>Choose a PNG, JPEG, or WebP image\./);
});

test('editor workspace orders details, images, sizes, and preview tabs, and hides uploads in text mode', async () => {
  const { AdEditorWorkspace } = await import('../app/advertise/new/ad-editor');

  const imageModeHtml = renderToStaticMarkup(
    createElement(AdEditorWorkspace, { initialFormat: 'image' }),
  );

  const detailsIndex = imageModeHtml.indexOf('Ad details');
  const imagesIndex = imageModeHtml.indexOf('Ad images');
  const sizesIndex = imageModeHtml.indexOf('Ad sizes');
  const previewIndex = imageModeHtml.indexOf('Ad preview');

  assert.ok(detailsIndex >= 0);
  assert.ok(imagesIndex > detailsIndex);
  assert.ok(sizesIndex > imagesIndex);
  assert.ok(previewIndex > sizesIndex);
  assert.equal((imageModeHtml.match(/>Add image<\/button>/g) ?? []).length, 3);

  assert.match(imageModeHtml, /type="radio"[^>]*value="image"/);
  assert.match(imageModeHtml, /type="radio"[^>]*value="text"/);
  assert.match(imageModeHtml, /maxLength="70"/);
  assert.match(imageModeHtml, /maxLength="140"/);
  assert.match(imageModeHtml, /maxLength="40"/);
  assert.match(imageModeHtml, /role="tablist"/);
  assert.equal((imageModeHtml.match(/role="tab"/g) ?? []).length, 3);
  assert.match(imageModeHtml, /role="tabpanel"/);

  const textModeHtml = renderToStaticMarkup(
    createElement(AdEditorWorkspace, { initialFormat: 'text' }),
  );

  assert.doesNotMatch(textModeHtml, /Ad images/);
  assert.doesNotMatch(textModeHtml, /type="file"/);
  assert.match(textModeHtml, /Ad details/);
  assert.match(textModeHtml, />Continue<\/button>/);
  assert.match(textModeHtml, />Save draft for later<\/button>/);
  assert.doesNotMatch(textModeHtml, /Submit for review/);
  assert.match(textModeHtml, /Ad sizes/);
  assert.match(textModeHtml, /Ad preview/);
});

test('editor loading.tsx renders an accessible responsive skeleton', async () => {
  const { default: AdEditorLoading } =
    await import('../app/advertise/new/loading');
  const html = renderToStaticMarkup(createElement(AdEditorLoading));

  assert.match(html, /role="status"/);
  assert.match(html, /aria-label="Loading ad editor"/);
  assert.match(html, /aria-hidden="true"/);
});

test('an image draft encodes artwork once and saves with PUT', async (t) => {
  const { persistAdDraft } = await import('../lib/advertise/ad-draft-client');
  const jpegBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);
  const expectedJpeg = `data:image/jpeg;base64,${Buffer.from(jpegBytes).toString('base64')}`;
  const close = t.mock.fn();
  const toBlob = t.mock.fn(
    (callback: (blob: Blob | null) => void, type?: string) => {
      callback(new Blob([jpegBytes], { type: type ?? 'image/jpeg' }));
    },
  );
  const createImageBitmapMock = t.mock.fn(
    async (source: ImageBitmapSource, options?: ImageBitmapOptions) => {
      void source;
      void options;
      return {
        width: 100,
        height: 50,
        close,
      };
    },
  );
  const requests: (RequestInit | undefined)[] = [];
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    requests.push(options);
    return new Response(options ? '{}' : 'image');
  });
  class MockFileReader {
    result: string | ArrayBuffer | null = null;
    error: DOMException | null = null;
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    readAsDataURL(blob: Blob) {
      void blob
        .arrayBuffer()
        .then((buffer) => {
          const base64 = Buffer.from(buffer).toString('base64');
          this.result = `data:${blob.type || 'application/octet-stream'};base64,${base64}`;
          this.onload?.();
        })
        .catch(() => {
          this.onerror?.();
        });
    }
  }
  const context = { fillStyle: '', fillRect() {}, drawImage() {} };
  const browserGlobals = {
    createImageBitmap: createImageBitmapMock,
    FileReader: MockFileReader,
    document: {
      createElement: () => ({
        width: 0,
        height: 0,
        getContext: () => context,
        toBlob,
      }),
    },
    window: new EventTarget(),
  };
  Object.assign(globalThis, browserGlobals);
  try {
    await persistAdDraft(
      'draft-id',
      {
        format: 'image',
        headline: 'Test ad',
        description: '',
        businessName: '',
        destinationUrl: 'https://example.com',
        sizes: ['tall'],
      },
      {
        tall: { url: 'blob:artwork', name: 'test.png' },
        compact: null,
        wide: null,
      },
    );
    assert.equal(requests[1]?.method, 'PUT');
    assert.deepEqual(JSON.parse(String(requests[1]?.body)).artwork, {
      tall: expectedJpeg,
    });
    assert.equal(toBlob.mock.callCount(), 1);
    assert.equal(close.mock.callCount(), 1);
    assert.deepEqual(createImageBitmapMock.mock.calls[0]?.arguments[1], {
      imageOrientation: 'from-image',
    });
  } finally {
    for (const key of Object.keys(browserGlobals))
      Reflect.deleteProperty(globalThis, key);
  }
});

test('persistAdDraft skips re-encoding when passed a JPEG data URL', async (t) => {
  const { persistAdDraft } = await import('../lib/advertise/ad-draft-client');
  const jpeg = 'data:image/jpeg;base64,/9j/4A==';
  const createImageBitmapMock = t.mock.fn();
  const toBlob = t.mock.fn();
  const requests: (RequestInit | undefined)[] = [];
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    requests.push(options);
    return new Response('{}');
  });
  const browserGlobals = {
    createImageBitmap: createImageBitmapMock,
    document: {
      createElement: () => ({ getContext: () => ({}), toBlob }),
    },
    window: new EventTarget(),
  };
  Object.assign(globalThis, browserGlobals);
  try {
    await persistAdDraft(
      'draft-id',
      {
        format: 'image',
        headline: 'Test ad',
        description: '',
        businessName: '',
        destinationUrl: 'https://example.com',
        sizes: ['tall'],
      },
      {
        tall: { url: jpeg, name: 'test.jpg' },
        compact: null,
        wide: null,
      },
    );
    assert.equal(requests.length, 1);
    assert.equal(requests[0]?.method, 'PUT');
    assert.deepEqual(JSON.parse(String(requests[0]?.body)).artwork, {
      tall: jpeg,
    });
    assert.equal(createImageBitmapMock.mock.callCount(), 0);
    assert.equal(toBlob.mock.callCount(), 0);
  } finally {
    for (const key of Object.keys(browserGlobals))
      Reflect.deleteProperty(globalThis, key);
  }
});

test('compressAdImage rejects on non-ok fetch and oversized output', async (t) => {
  const { compressAdImage } = await import('../lib/advertise/ad-draft-client');
  const { AD_IMAGE_LIMIT_KB } = await import('../lib/advertise/ad-sizes');

  t.mock.method(
    globalThis,
    'fetch',
    async () => new Response(null, { status: 404 }),
  );
  await assert.rejects(
    () => compressAdImage('blob:missing'),
    /Could not read the selected image\./,
  );

  const oversized = new Uint8Array(AD_IMAGE_LIMIT_KB * 1000 + 1);
  const close = t.mock.fn();
  const toBlob = t.mock.fn(
    (callback: (blob: Blob | null) => void, type?: string) => {
      callback(new Blob([oversized], { type: type ?? 'image/jpeg' }));
    },
  );
  t.mock.method(globalThis, 'fetch', async () => new Response('image'));
  const context = { fillStyle: '', fillRect() {}, drawImage() {} };
  const browserGlobals = {
    createImageBitmap: async () => ({ width: 100, height: 50, close }),
    document: {
      createElement: () => ({
        width: 0,
        height: 0,
        getContext: () => context,
        toBlob,
      }),
    },
  };
  Object.assign(globalThis, browserGlobals);
  try {
    await assert.rejects(
      () => compressAdImage('blob:oversized'),
      /Choose a smaller image\./,
    );
    assert.equal(close.mock.callCount(), 1);
  } finally {
    for (const key of Object.keys(browserGlobals))
      Reflect.deleteProperty(globalThis, key);
  }
});

test('fitImage respects custom maxDimension', async (t) => {
  const { fitImage } = await import('../lib/prepare-file/image');
  const context = { fillStyle: '', fillRect() {}, drawImage() {} };
  const toBlob = t.mock.fn(
    (callback: (blob: Blob | null) => void, type?: string) => {
      callback(
        new Blob([new Uint8Array([1, 2, 3])], { type: type ?? 'image/jpeg' }),
      );
    },
  );
  const browserGlobals = {
    document: {
      createElement: () => ({
        width: 0,
        height: 0,
        getContext: () => context,
        toBlob,
      }),
    },
  };
  Object.assign(globalThis, browserGlobals);
  try {
    const bitmap = {
      width: 3600,
      height: 1800,
      close() {},
    } as unknown as ImageBitmap;
    const defaultResult = await fitImage(
      bitmap,
      200,
      new AbortController().signal,
    );
    assert.equal(defaultResult.width, 1800);
    assert.equal(defaultResult.height, 900);

    const customResult = await fitImage(
      bitmap,
      200,
      new AbortController().signal,
      undefined,
      700,
    );
    assert.equal(customResult.width, 700);
    assert.equal(customResult.height, 350);
  } finally {
    for (const key of Object.keys(browserGlobals))
      Reflect.deleteProperty(globalThis, key);
  }
});

test('My ads shows the persisted funded balance without checkout controls', async () => {
  const { CampaignList } =
    await import('../app/advertise/my-ads/campaign-list');
  const campaign = {
    id: 'campaign',
    draftId: 'draft',
    headline: 'Sample campaign',
    budgetPaise: 10000,
    fundedPaise: 10000,
    spentPaise: 0,
    remainingPaise: 10000,
    checkoutStarted: true,
    status: 'funded' as const,
  };
  const render = (
    summary: Parameters<typeof CampaignList>[0]['campaigns'][number],
  ) =>
    renderToStaticMarkup(createElement(CampaignList, { campaigns: [summary] }));

  const funded = render(campaign);
  assert.match(funded, /Remaining balance<\/dt><dd[^>]*><strong>₹100\.00/);
  assert.match(funded, /Total funded ₹100\.00/);
  assert.match(funded, /Amount spent<\/dt><dd[^>]*><strong>₹0\.00/);
  assert.match(funded, /Qualified views<\/dt><dd[^>]*><strong>0<\/strong>/);
  assert.match(funded, /Qualified clicks<\/dt><dd[^>]*><strong>0<\/strong>/);
  assert.doesNotMatch(funded, /<button/);

  assert.match(
    render({ ...campaign, spentPaise: 10000, remainingPaise: 0 }),
    /Remaining balance<\/dt><dd[^>]*><strong>₹0\.00/,
  );
  const unpaid = render({
    ...campaign,
    status: 'awaiting-payment',
    fundedPaise: 0,
    remainingPaise: 0,
  });
  assert.match(unpaid, /Awaiting payment.*Check payment/);
  assert.doesNotMatch(unpaid.split('<ul')[1], /Total funded/);
});

test('My ads totals persisted campaign funds above the campaign rows', async () => {
  const { CampaignList } =
    await import('../app/advertise/my-ads/campaign-list');
  const campaign = {
    id: 'first',
    draftId: 'first-draft',
    headline: 'Sample campaign',
    budgetPaise: 10000,
    fundedPaise: 10000,
    spentPaise: 2500,
    remainingPaise: 7500,
    checkoutStarted: true,
    status: 'funded' as const,
  };
  const html = renderToStaticMarkup(
    createElement(CampaignList, {
      campaigns: [
        campaign,
        {
          ...campaign,
          id: 'second',
          fundedPaise: 100,
          spentPaise: 0,
          remainingPaise: 100,
        },
        {
          ...campaign,
          id: 'unpaid',
          budgetPaise: 50000,
          fundedPaise: 0,
          spentPaise: 0,
          remainingPaise: 0,
          status: 'awaiting-payment',
        },
      ],
    }),
  );
  const summary = html.split('<ul')[0];
  assert.match(summary, /Total funded<\/dt><dd[^>]*><strong>₹101\.00/);
  assert.match(summary, /Total spent<\/dt><dd[^>]*><strong>₹25\.00/);
  assert.match(
    summary,
    /Remaining across campaigns<\/dt><dd[^>]*><strong>₹76\.00/,
  );
});

test('the campaign budget shows the reach estimate before the single checkout action', async () => {
  const { CampaignSetup } = await import('../app/advertise/new/campaign-setup');
  const html = renderToStaticMarkup(
    createElement(CampaignSetup, {
      draftId: 'draft',
      amount: '1.00',
      onAmountChange: () => {},
      onBack: () => {},
    }),
  );
  assert.match(
    html,
    /Qualified views[\s\S]*Up to <strong>100<\/strong>[\s\S]*Continue to checkout/,
  );
  assert.match(
    html,
    /In Live Mode, Razorpay will charge the campaign amount if you confirm payment\. Your ad will not run while delivery is paused\.[\s\S]*mailto:contact@hodivo\.app[\s\S]*Continue to checkout/,
  );
  assert.doesNotMatch(html, /Prepare checkout|Payment summary/);
});

test('CampaignList links each campaign headline to its detail page and shows private preview copy', async () => {
  const { CampaignList } =
    await import('../app/advertise/my-ads/campaign-list');
  const html = renderToStaticMarkup(
    createElement(CampaignList, {
      campaigns: [
        {
          id: '11111111-1111-4111-8111-111111111111',
          draftId: '22222222-2222-4222-8222-222222222222',
          headline: 'Private preview campaign',
          budgetPaise: 10000,
          fundedPaise: 10000,
          spentPaise: 0,
          remainingPaise: 10000,
          checkoutStarted: true,
          status: 'funded',
        },
      ],
    }),
  );
  assert.match(
    html,
    /<a href="\/advertise\/my-ads\/11111111-1111-4111-8111-111111111111"><strong>Private preview campaign<\/strong><\/a>/,
  );
  assert.doesNotMatch(html, /Ad delivery is currently paused\./);
  assert.match(
    html,
    /Live campaigns serve automatically once direct slots are enabled\. Pause or resume anytime from campaign details\./,
  );
});

test('CampaignDetailView renders status badge, destination link, size tabs, and artwork preview', async () => {
  const { CampaignDetailView } =
    await import('../app/advertise/my-ads/[id]/campaign-detail');
  const html = renderToStaticMarkup(
    createElement(CampaignDetailView, {
      campaign: {
        id: '11111111-1111-4111-8111-111111111111',
        draftId: '22222222-2222-4222-8222-222222222222',
        headline: 'Spring Coaching',
        budgetPaise: 50000,
        fundedPaise: 50000,
        spentPaise: 10000,
        remainingPaise: 40000,
        qualifiedViews: 42,
        qualifiedClicks: 3,
        checkoutStarted: true,
        status: 'funded',
        format: 'image',
        sizes: ['compact', 'wide'],
        hasArtwork: true,
        artworkRevision: '33333333-3333-4333-8333-333333333333',
        businessName: 'Hodivo Prep',
        description: 'Daily mock tests',
        destinationUrl: 'https://hodivo.app/papers',
        destinationHostname: 'hodivo.app',
      },
    }),
  );
  assert.match(html, /href="\/advertise\/my-ads"/);
  assert.match(html, /<h1>Spring Coaching<\/h1>/);
  assert.match(html, />Live</);
  assert.match(
    html,
    /<a href="https:\/\/hodivo\.app\/papers" target="_blank" rel="noopener noreferrer">hodivo\.app<\/a>/,
  );
  assert.match(html, /role="tab"[^>]*>Compact banner<\/button>/);
  assert.match(html, /role="tab"[^>]*>Wide banner<\/button>/);
  assert.match(
    html,
    /src="\/api\/ad-campaigns\/11111111-1111-4111-8111-111111111111\/artwork\/compact\?v=33333333-3333-4333-8333-333333333333"/,
  );
  assert.match(html, /Placement preview/);
});

test('CampaignDetailView owner controls handle live, paused, deletable, and rejected campaigns', async () => {
  const { CampaignDetailView } =
    await import('../app/advertise/my-ads/[id]/campaign-detail');
  const baseCampaign = {
    id: '11111111-1111-4111-8111-111111111111',
    draftId: '22222222-2222-4222-8222-222222222222',
    headline: 'Owner Controls Test',
    budgetPaise: 50000,
    fundedPaise: 50000,
    spentPaise: 10000,
    remainingPaise: 40000,
    checkoutStarted: true,
    status: 'funded' as const,
    deliveryState: 'active' as const,
    format: 'text' as const,
    sizes: ['compact'],
    hasArtwork: false,
    businessName: 'Hodivo Prep',
    description: 'Daily mock tests',
    destinationUrl: 'https://hodivo.app/papers',
    destinationHostname: 'hodivo.app',
  };

  const liveHtml = renderToStaticMarkup(
    createElement(CampaignDetailView, { campaign: baseCampaign }),
  );
  assert.match(liveHtml, />Pause<\/button>/);
  assert.doesNotMatch(liveHtml, />Resume<\/button>/);
  assert.doesNotMatch(liveHtml, />Delete<\/button>/);
  assert.match(liveHtml, /Pause to stop delivery anytime\./);

  const pausedHtml = renderToStaticMarkup(
    createElement(CampaignDetailView, {
      campaign: { ...baseCampaign, deliveryState: 'paused' },
    }),
  );
  assert.match(pausedHtml, />Resume<\/button>/);
  assert.doesNotMatch(pausedHtml, />Pause<\/button>/);
  assert.match(pausedHtml, /Pause to stop delivery anytime\./);

  const deletableHtml = renderToStaticMarkup(
    createElement(CampaignDetailView, {
      campaign: {
        ...baseCampaign,
        status: 'awaiting-payment',
        fundedPaise: 0,
        spentPaise: 0,
        remainingPaise: 0,
        checkoutStarted: false,
      },
    }),
  );
  assert.match(deletableHtml, />Delete<\/button>/);
  assert.doesNotMatch(deletableHtml, /Pause to stop delivery anytime\./);

  const awaitingCheckoutStartedHtml = renderToStaticMarkup(
    createElement(CampaignDetailView, {
      campaign: {
        ...baseCampaign,
        status: 'awaiting-payment',
        fundedPaise: 0,
        spentPaise: 0,
        remainingPaise: 0,
        checkoutStarted: true,
      },
    }),
  );
  assert.doesNotMatch(awaitingCheckoutStartedHtml, />Delete<\/button>/);
  assert.doesNotMatch(awaitingCheckoutStartedHtml, />Pause<\/button>/);
  assert.doesNotMatch(
    awaitingCheckoutStartedHtml,
    /Pause to stop delivery anytime\./,
  );

  const rejectedHtml = renderToStaticMarkup(
    createElement(CampaignDetailView, {
      campaign: {
        ...baseCampaign,
        deliveryState: 'rejected',
        rejectedReason: '<img src=x onerror=alert(1)> Bad ad',
      },
    }),
  );
  assert.match(rejectedHtml, /Rejected \(by Hodivo\)/);
  assert.match(rejectedHtml, /This campaign was taken down by Hodivo\./);
  assert.doesNotMatch(rejectedHtml, /<img src=x/);
  assert.match(rejectedHtml, /&lt;img src=x onerror=alert\(1\)&gt; Bad ad/);
  assert.doesNotMatch(rejectedHtml, />Resume<\/button>/);
  assert.doesNotMatch(rejectedHtml, />Pause<\/button>/);
});
