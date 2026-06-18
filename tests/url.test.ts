import { describe, it, expect } from '@jest/globals';
import { extractDocumentId } from '../src/url.js';

describe('extractDocumentId', () => {
  it('通常の編集URLからIDを抽出できる', () => {
    const url =
      'https://docs.google.com/document/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/edit';
    expect(extractDocumentId(url)).toBe('1AbCdEfGhIjKlMnOpQrStUvWxYz');
  });

  it('フラグメント付きURLからIDを抽出できる', () => {
    const url =
      'https://docs.google.com/document/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/edit#heading=h.foo';
    expect(extractDocumentId(url)).toBe('1AbCdEfGhIjKlMnOpQrStUvWxYz');
  });

  it('ハイフンとアンダースコアを含むIDを抽出できる', () => {
    const url = 'https://docs.google.com/document/d/1Ab-Cd_EfGh/edit';
    expect(extractDocumentId(url)).toBe('1Ab-Cd_EfGh');
  });

  it('無効なURLでエラーを投げる', () => {
    expect(() => extractDocumentId('https://example.com')).toThrow(
      '無効なドキュメントURLです'
    );
  });

  it('スプレッドシートURLでエラーを投げる', () => {
    expect(() =>
      extractDocumentId('https://docs.google.com/spreadsheets/d/abc/edit')
    ).toThrow('無効なドキュメントURLです');
  });

  it('空文字列でエラーを投げる', () => {
    expect(() => extractDocumentId('')).toThrow('無効なドキュメントURLです');
  });
});
