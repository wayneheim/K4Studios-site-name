import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
const output = await build({
  entryPoints: ["src/utils/imageDelivery.js"],
  bundle: true,
  write: false,
  format: "esm",
  platform: "node",
  define: { "import.meta.env": "{}" },
});
const {
  selectImageDeliveryUrl,
  imageJpegFallbackUrl,
  normalizeImageDeliveryUrl,
  installImageDeliveryFallback,
} = await import(
  "data:text/javascript;base64," +
    Buffer.from(output.outputFiles[0].text).toString("base64")
);
const registry = {
  images: {
    "i-test": {
      checksum: "a".repeat(32),
      variants: { s: {}, m: {}, l: {}, xl: {} },
    },
  },
};
test('approved acquisition catalog selects WebP before enrollment and namespaces JPEG fallback', () => {
  const options = {enabled:true,registry:{enabled:true,acquisitionEnabled:true,images:{},eligibleImages:{'i-new':[0]}}};
  assert.match(selectImageDeliveryUrl('i-new','m','/img/i-new/m/test.jpg',options), /\/m\/test\.webp\?__k4delivery=/);
  assert.match(selectImageDeliveryUrl('i-new','l','/img/i-new/test.jpg',options), /test\.webp\?__k4delivery=/);
  assert.equal(selectImageDeliveryUrl('i-archive','m','/img/i-archive/m/test.jpg',options), '/img/i-archive/m/test.jpg');
  const fallback = new URL(imageJpegFallbackUrl('/img/i-new/m/test.webp','https://www.k4studios.com'));
  assert.equal(fallback.pathname, '/img/i-new/m/test.jpg');
  assert.equal(fallback.searchParams.get('__k4format'), 'jpeg');
  assert.ok(fallback.searchParams.has('__k4delivery'));
});

test("literal proxy URLs preserve their requested size through shared normalization", () => {
  const options = { registry, enabled: true };
  assert.match(
    normalizeImageDeliveryUrl("/img/i-test/m.jpg", options),
    /\/m\.webp\?/,
  );
  assert.match(
    normalizeImageDeliveryUrl("/img/i-test/m/title.jpg", options),
    /\/m\/title\.webp\?/,
  );
  assert.match(
    normalizeImageDeliveryUrl("/img/i-test/title.jpg", options),
    /title\.webp\?/,
  );
  assert.equal(
    normalizeImageDeliveryUrl("/images/logo.webp", options),
    "/images/logo.webp",
  );
});

test("WebP is opt-in and requires an enrolled ready variant", () => {
  const url = "/img/i-test/s/title.jpg";
  assert.equal(selectImageDeliveryUrl("i-test", "s", url, { registry }), url);
  assert.equal(
    selectImageDeliveryUrl("i-missing", "s", url, { registry, enabled: true }),
    url,
  );
  assert.equal(
    selectImageDeliveryUrl("i-test", "s", url, {
      registry: { ...registry, enabled: false },
      enabled: true,
    }),
    url,
  );
  assert.match(
    selectImageDeliveryUrl("i-test", "s", url, { registry, enabled: true }),
    /title\.webp\?__k4delivery=/,
  );
});
test("XL stays JPEG and legacy src uses the XL asset", () => {
  for (const size of ["xl", "src"])
    assert.match(
      selectImageDeliveryUrl("i-test", size, "/img/i-test/" + size + ".jpg", {
        registry,
        enabled: true,
      }),
      /\.jpg\?__k4delivery=/,
    );
  assert.match(
    selectImageDeliveryUrl('i-test','l','/img/i-test/title.jpg',{registry,enabled:true}),
    /title\.webp\?/,
  );
  assert.match(
    selectImageDeliveryUrl('i-test','l','/img/i-test/title.jpg',{registry,enabled:true,forceJpeg:true}),
    /title\.jpg\?/,
  );
  assert.match(
    selectImageDeliveryUrl("i-test", "m", "/img/i-test/m/title.jpg", {
      registry,
      enabled: true,
      forceJpeg: true,
    }),
    /title\.jpg\?/,
  );
});
test("shared error fallback preserves semantic names, responsive URL query and JPEG cache transition", () => {
  const result = new URL(
    imageJpegFallbackUrl(
      "/img/i-test/m/title.webp?foo=1",
      "https://www.k4studios.com",
    ),
  );
  assert.equal(result.pathname, "/img/i-test/m/title.jpg");
  assert.equal(result.searchParams.get("foo"), "1");
  assert.ok(result.searchParams.get("__k4delivery"));
  assert.equal(
    imageJpegFallbackUrl("https://example.com/img/i-test/s.webp"),
    null,
  );
  assert.equal(imageJpegFallbackUrl("/images/logo.webp"), null);
  assert.equal(imageJpegFallbackUrl("/img/i-test/m.jpg"), null);
});

test('actual photo basenames retain underscores and case through WebP selection and JPG fallback',()=>{
  const jpeg='/img/i-test/m/_HF26695-Edit-M.jpg?existing=1';
  const webp=selectImageDeliveryUrl('i-test','m',jpeg,{registry,enabled:true});
  assert.equal(new URL(webp,'https://www.k4studios.com').pathname,'/img/i-test/m/_HF26695-Edit-M.webp');
  const fallback=new URL(imageJpegFallbackUrl(webp));
  assert.equal(fallback.pathname,'/img/i-test/m/_HF26695-Edit-M.jpg');
  assert.equal(fallback.searchParams.get('existing'),'1');
});

test('a preview tries medium WebP, medium JPEG, then declared large JPEG only on failures', () => {
  const image = {
    tagName:'IMG',src:'https://www.k4studios.com/img/i-test/m/title.webp',currentSrc:'',srcset:'',
    getAttribute:()=>'/img/i-test/title.jpg',closest:()=>null,
  };
  const recover = installImageDeliveryFallback({addEventListener(){},images:[]},'https://www.k4studios.com');
  assert.match(image.src,/\/m\/title\.webp$/);
  recover(image);
  assert.match(image.src,/\/m\/title\.jpg\?/);
  image.currentSrc=image.src;
  recover(image);
  assert.equal(image.src,'https://www.k4studios.com/img/i-test/title.jpg');
  image.currentSrc=image.src;
  recover(image);
  assert.equal(image.src,'https://www.k4studios.com/img/i-test/title.jpg');
});

test('preview size fallback cannot switch image identities, hosts, or grow to XL', () => {
  for (const fallback of ['/img/i-other/title.jpg','https://example.com/img/i-test/title.jpg','/img/i-test/xl/title.jpg']) {
    const image={tagName:'IMG',src:'https://www.k4studios.com/img/i-test/m/title.jpg',currentSrc:'',getAttribute:()=>fallback,closest:()=>null};
    const recover=installImageDeliveryFallback({addEventListener(){},images:[]},'https://www.k4studios.com');
    recover(image);
    assert.equal(image.src,'https://www.k4studios.com/img/i-test/m/title.jpg');
  }
});
test('a failed L WebP uses the same-size JPEG and a declared L WebP cannot loop',()=>{
 const recover=installImageDeliveryFallback({addEventListener(){},images:[]},'https://www.k4studios.com');
 const image={tagName:'IMG',src:'https://www.k4studios.com/img/i-test/title.webp',currentSrc:'',getAttribute:()=>null,closest:()=>null};
 const expected = imageJpegFallbackUrl(image.src, 'https://www.k4studios.com');
 recover(image);assert.equal(image.src, expected);
 image.currentSrc=image.src;recover(image);assert.equal(image.src, expected);
 const preview={tagName:'IMG',src:'https://www.k4studios.com/img/i-test/m/title.jpg',currentSrc:'',getAttribute:()=>'/img/i-test/title.webp',closest:()=>null};
 recover(preview);assert.equal(preview.src, expected);
});
