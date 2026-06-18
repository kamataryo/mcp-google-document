import { google, docs_v1 } from 'googleapis';
import { GoogleAuth } from 'google-auth-library';

export interface DocumentMeta {
  documentId: string;
  title: string;
  bodyEndIndex: number;
}

export class DocsClient {
  private docsApi: docs_v1.Docs;

  constructor(auth: GoogleAuth) {
    this.docsApi = google.docs({ version: 'v1', auth });
  }

  async getMetadata(documentId: string): Promise<DocumentMeta> {
    const res = await this.docsApi.documents.get({ documentId });
    const data = res.data;
    const content = data.body?.content ?? [];
    const last = content[content.length - 1];
    const bodyEndIndex = last?.endIndex ?? 1;
    return {
      documentId,
      title: data.title ?? '',
      bodyEndIndex,
    };
  }

  // ponytail: スタイル・リンク・見出しは捨てて素のテキストだけ抽出。画像は [image: タイトル] に置換。
  async readPlainText(documentId: string): Promise<string> {
    const res = await this.docsApi.documents.get({ documentId });
    const data = res.data;
    const inlineObjects = data.inlineObjects ?? {};
    const content = data.body?.content ?? [];
    return content.map((el) => structuralToText(el, inlineObjects)).join('');
  }

  // ponytail: 本文を全消去 → 新テキストを一括挿入の素朴版。スタイルや書式は引き継がない。
  async replaceAllText(documentId: string, text: string): Promise<void> {
    const meta = await this.getMetadata(documentId);
    const requests: docs_v1.Schema$Request[] = [];

    if (meta.bodyEndIndex > 2) {
      requests.push({
        deleteContentRange: {
          range: { startIndex: 1, endIndex: meta.bodyEndIndex - 1 },
        },
      });
    }

    if (text.length > 0) {
      requests.push({
        insertText: {
          location: { index: 1 },
          text,
        },
      });
    }

    if (requests.length === 0) return;

    await this.docsApi.documents.batchUpdate({
      documentId,
      requestBody: { requests },
    });
  }

  async appendText(documentId: string, text: string): Promise<void> {
    if (text.length === 0) return;
    const meta = await this.getMetadata(documentId);
    await this.docsApi.documents.batchUpdate({
      documentId,
      requestBody: {
        requests: [
          {
            insertText: {
              location: { index: Math.max(1, meta.bodyEndIndex - 1) },
              text,
            },
          },
        ],
      },
    });
  }
}

function structuralToText(
  el: docs_v1.Schema$StructuralElement,
  inlineObjects: { [id: string]: docs_v1.Schema$InlineObject }
): string {
  if (el.paragraph) {
    return (el.paragraph.elements ?? [])
      .map((pe) => paragraphElementToText(pe, inlineObjects))
      .join('');
  }
  if (el.table) {
    return (el.table.tableRows ?? [])
      .map((row) =>
        (row.tableCells ?? [])
          .map((cell) =>
            (cell.content ?? [])
              .map((c) => structuralToText(c, inlineObjects))
              .join('')
          )
          .join('\t')
      )
      .join('');
  }
  return '';
}

function paragraphElementToText(
  pe: docs_v1.Schema$ParagraphElement,
  inlineObjects: { [id: string]: docs_v1.Schema$InlineObject }
): string {
  if (pe.textRun?.content) return pe.textRun.content;
  if (pe.inlineObjectElement?.inlineObjectId) {
    const id = pe.inlineObjectElement.inlineObjectId;
    const obj = inlineObjects[id];
    const embedded = obj?.inlineObjectProperties?.embeddedObject;
    const name = embedded?.title || embedded?.description || id;
    return `[image: ${name}]`;
  }
  return '';
}
