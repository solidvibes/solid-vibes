import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { findIcon } from '../../lib/logbook/icons.mjs';

function png(width) {
  const b = Buffer.alloc(33);
  b.writeUInt32BE(0x89504e47, 0);
  b.writeUInt32BE(0x0d0a1a0a, 4);
  b.write('IHDR', 12);
  b.writeUInt32BE(width, 16);
  b.writeUInt32BE(width, 20);
  return b;
}

function project(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'logbook-icons-'));
  for (const [rel, body] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), body);
  }
  return root;
}

const decoded = uri => Buffer.from(uri.split(',')[1], 'base64');

test('an app icon near 180 px wins over favicons and other sizes', () => {
  const root = project({
    'web/favicon.svg': '<svg/>',
    'app/ios/Runner/Assets.xcassets/AppIcon.appiconset/Icon-40.png': png(40),
    'app/ios/Runner/Assets.xcassets/AppIcon.appiconset/Icon-120.png': png(120),
    'app/ios/Runner/Assets.xcassets/AppIcon.appiconset/Icon-180.png': png(180),
    'app/ios/Runner/Assets.xcassets/AppIcon.appiconset/Icon-1024.png': png(1024),
  });
  const uri = findIcon(root);
  assert.match(uri, /^data:image\/png;base64,/);
  assert.equal(decoded(uri).readUInt32BE(16), 180);
});

test('a site favicon.svg is used when there is no app icon', () => {
  const root = project({ 'public/favicon.svg': '<svg id="f"/>', 'public/icon.png': png(256) });
  assert.equal(decoded(findIcon(root)).toString(), '<svg id="f"/>');
});

test('skipped folders, too-small and non-square icons are ignored', () => {
  const root = project({
    'node_modules/x/AppIcon.appiconset/a.png': png(180),
    'example/web/icons/Icon-192.png': png(192),
    'web/favicon.png': png(16),
  });
  assert.equal(findIcon(root), null);
});

test('a missing folder has no icon', () => {
  assert.equal(findIcon(path.join(os.tmpdir(), 'logbook-no-such-folder')), null);
});

test('an unreadable icon is skipped, not a crash', () => {
  const root = project({ 'web/icons/Icon-192.png': png(192), 'public/favicon.svg': '<svg id="ok"/>' });
  const bad = path.join(root, 'web/icons/Icon-192.png');
  fs.chmodSync(bad, 0);
  try {
    assert.equal(decoded(findIcon(root)).toString(), '<svg id="ok"/>');
  } finally {
    fs.chmodSync(bad, 0o644);
  }
});

test('the home folder and its parents are not searched', () => {
  const root = project({ 'public/favicon.svg': '<svg/>' });
  assert.equal(findIcon(root, root), null);
  assert.equal(findIcon(path.dirname(root), root), null);
  assert.ok(findIcon(root, root + '-home'));
});
