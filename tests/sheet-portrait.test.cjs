const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { sheetPortrait } = require(path.join(require("./compile.cjs")(), "ytsheet/portrait.js"));

const url = "https://yutorize.work/ytsheet/ar2e/?id=Test12";
const strategy = "https://ar2ekapibarara.sakura.ne.jp/ytsheet2/ar2e/?id=Sample-001";
const image = (n, cache = "", base = url) => base + "&mode=image&imageNo=" + n + "&cache=" + cache;
test("use the main portrait, not slot one, and send only the selected image parameters", () => {
  const raw = {
    id: "Test12",
    sheetURL: url,
    imageMaxCount: 3,
    mainImage: "2",
    image: "jpg",
    imageSpoiler: "spoiler",
    imageUpdate: 111,
    imageURL: image(1, 111),
    image2: "webp",
    imageURL2: image(2, 222),
    imageUpdate2: "222",
  };
  const before = structuredClone(raw);
  assert.deepEqual(sheetPortrait(raw, url + "&mode=json&log=1&callback=x#foo"), {
    url: image(2, 222),
    hidden: false,
  });
  assert.deepEqual(raw, before);
});
test("the selected slot's spoiler prevents automatic display", () => {
  for (const reason of ["R-18", "R-18G", "spoiler", "sensitive", "1", true]) {
    assert.deepEqual(sheetPortrait({ mainImage: 3, image3: "png", imageSpoiler3: reason }, url), {
      url: image(3),
      hidden: true,
    });
  }
  assert.deepEqual(sheetPortrait({ image: "gif", imageSpoiler: "0" }, url), {
    url: image(1),
    hidden: false,
  });
  assert.equal(sheetPortrait({ image: "jpg", imageHide: "1" }, url), undefined);
});
test("legacy endpoints, strategy and sheets with only a registered image", () => {
  assert.deepEqual(sheetPortrait({ imageURL: url + "&mode=image&cache=444" }, url), {
    url: image(1, 444),
    hidden: false,
  });
  assert.deepEqual(
    sheetPortrait({ imageURL: "./?id=Test12&mode=image&callback=test&cache=123#top" }, url),
    { url: image(1, 123), hidden: false },
  );
  assert.deepEqual(sheetPortrait({ image: "jpeg", imageUpdate: 222 }, strategy), {
    url: image(1, 222, strategy),
    hidden: false,
  });
  assert.deepEqual(
    sheetPortrait(
      { imageURL: strategy + "&mode=image&cache=123", imageSpoiler: "spoiler" },
      strategy,
    ),
    { url: image(1, 123, strategy), hidden: true },
  );
  assert.deepEqual(sheetPortrait({ image2: "png", image3: "webp" }, url), {
    url: image(2),
    hidden: false,
  });
});
test("no registration, stale update timestamps and unsupported content are not portraits", () => {
  for (const raw of [
    {},
    { image: "", imageUpdate: "123" },
    { imageMaxCount: 3, mainImage: 2 },
    { image: "svg" },
    { image: "https://example.org/sample.png" },
    { image: {} },
  ])
    assert.equal(sheetPortrait(raw, url), undefined);
});
test("never direct the browser to a supplied external URL or a different character", () => {
  for (const hint of [
    "javascript:alert(1)",
    "//example.org/",
    image(1, 111, strategy),
    url + "&mode=edit",
    url + "&id=other&mode=image",
    url.replace("Test12", "Other1") + "&mode=image",
    image(2),
    url.replace("yutorize.work", "yutorize.work:8888") + "&mode=image",
    url.replace("yutorize.work", "user@yutorize.work") + "&mode=image",
  ]) {
    assert.equal(sheetPortrait({ imageURL: hint }, url), undefined, hint);
    assert.deepEqual(
      sheetPortrait({ image: "png", imageURL: hint, imageUpdate: "123&mode=edit" }, url),
      { url: image(1), hidden: false },
    );
  }
});
test("reject mismatched raw identity and untrusted saved sheet routes", () => {
  for (const sheet of [
    "",
    url + "&id=Other",
    url.replace("Test12", "other%26mode%3Dedit"),
    url.replace("yutorize.work", "yutorize.work.example.org"),
    url.replace("yutorize.work", "user:pass@yutorize.work"),
    url.replace("yutorize.work", "yutorize.work:8000"),
    url.replace("/ar2e/", "/admin/"),
    strategy.replace("ytsheet2", "other"),
    "file:///ytsheet/ar2e/?id=Test12",
  ]) {
    assert.equal(sheetPortrait({ image: "png" }, sheet), undefined, sheet);
  }
  assert.equal(sheetPortrait({ id: "Other", image: "jpg" }, url), undefined);
  assert.equal(sheetPortrait({ sheetURL: strategy, image: "jpg" }, url), undefined);
});
