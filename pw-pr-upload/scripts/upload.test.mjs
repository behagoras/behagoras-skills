import test from 'node:test';
import assert from 'node:assert/strict';
import { FORGEJO_PR, GITHUB_PR, teaToken, uploadedSnippet } from './upload.mjs';

test('tells GitHub and Forgejo pull request URLs apart', () => {
  assert.ok(GITHUB_PR.test('https://github.com/example-owner/example-repo/pull/427'));
  assert.ok(!GITHUB_PR.test('http://git.example.test:3000/o/r/pulls/1'));
  assert.deepEqual('http://git.example.test:3000/o/r.x/pulls/12'.match(FORGEJO_PR).slice(1), ['http://git.example.test:3000', 'o', 'r.x', '12']);
  for (const url of ['https://github.com/o/r/issues/1', 'https://example.test/o/r/pull/1', 'https://github.com/o/r/pull/1/files', 'http://git.example.test/o/r/pulls/1/files']) {
    assert.ok(!GITHUB_PR.test(url) && !FORGEJO_PR.test(url), url);
  }
});

test('waits until GitHub replaces the upload placeholder', () => {
  assert.equal(uploadedSnippet('![Uploading shot.png…]()'), null);
  const img = '<img width="900" alt="Uploading-shot" src="https://github.com/user-attachments/assets/0b1c2d3e-4f50-6789-abcd-ef0123456789" />';
  assert.equal(uploadedSnippet(`\n${img}\n`), img);
});

test('picks the tea login whose URL matches the PR origin', () => {
  const yaml = `logins:
    - name: other
      url: https://git.other.test
      token: OTHER_TOKEN
    - name: local
      url: "http://git.example.test:3000"
      token: LOCAL_TOKEN
      user: someone
`;
  assert.equal(teaToken(yaml, 'http://git.example.test:3000'), 'LOCAL_TOKEN');
  assert.equal(teaToken(yaml, 'http://git.unknown.test'), null);
});
