#!/usr/bin/env node

import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';
import { createAuth, getServiceAccountEmail } from './auth.js';
import { DocsClient } from './docs-client.js';
import { extractDocumentId } from './url.js';

interface Connection {
  documentId: string;
  documentUrl: string;
  title: string;
  connectedAt: string;
}

let connection: Connection | null = null;

function requireConnection(): Connection {
  if (!connection) {
    throw new Error(
      '先に connect_document でURLを指定して接続してください。'
    );
  }
  return connection;
}

class DocumentMCPServer {
  private server: Server;
  private docsClient: DocsClient | null = null;

  constructor() {
    this.server = new Server(
      { name: 'mcp-google-document', version: '0.1.0' },
      { capabilities: { tools: {} } }
    );
    this.setupHandlers();
  }

  private getDocsClient(): DocsClient {
    if (!this.docsClient) {
      const auth = createAuth();
      this.docsClient = new DocsClient(auth);
    }
    return this.docsClient;
  }

  private setupHandlers() {
    this.server.setRequestHandler(ListToolsRequestSchema, async () => ({
      tools: [
        {
          name: 'connect_document',
          description:
            'Google ドキュメントに接続します。URLを指定してください。',
          inputSchema: {
            type: 'object',
            properties: {
              url: {
                type: 'string',
                description:
                  'Google Document の URL（例: https://docs.google.com/document/d/{id}/edit）',
              },
            },
            required: ['url'],
          },
        },
        {
          name: 'disconnect_document',
          description: '現在接続中のドキュメントとの接続を解除します。',
          inputSchema: {
            type: 'object',
            properties: {},
            required: [],
          },
        },
        {
          name: 'get_document_info',
          description:
            '接続中のドキュメントのメタ情報（タイトル、本文末尾インデックス）を取得します。',
          inputSchema: {
            type: 'object',
            properties: {},
            required: [],
          },
        },
        {
          name: 'read_document',
          description:
            '接続中のドキュメントから本文をプレーンテキストで取得します。スタイルは無視。画像は [image: 名前] として表示されます。',
          inputSchema: {
            type: 'object',
            properties: {},
            required: [],
          },
        },
        {
          name: 'update_document',
          description:
            '接続中のドキュメントの本文を更新します。mode が replace（既定）なら全文置換、append なら末尾に追記します。スタイル指定はできません。',
          inputSchema: {
            type: 'object',
            properties: {
              text: {
                type: 'string',
                description: '書き込むプレーンテキスト',
              },
              mode: {
                type: 'string',
                enum: ['replace', 'append'],
                description: 'replace（既定）または append',
              },
            },
            required: ['text'],
          },
        },
      ],
    }));

    this.server.setRequestHandler(CallToolRequestSchema, async (request) => {
      const { name, arguments: args } = request.params;

      try {
        if (name === 'connect_document') {
          return await this.handleConnect(args as { url: string });
        }
        if (name === 'disconnect_document') {
          return this.handleDisconnect();
        }
        if (name === 'get_document_info') {
          return await this.handleGetInfo();
        }
        if (name === 'read_document') {
          return await this.handleRead();
        }
        if (name === 'update_document') {
          return await this.handleUpdate(
            args as { text: string; mode?: 'replace' | 'append' }
          );
        }
        throw new Error(`Unknown tool: ${name}`);
      } catch (error) {
        return {
          content: [
            {
              type: 'text',
              text: `エラー: ${error instanceof Error ? error.message : '不明なエラー'}`,
            },
          ],
          isError: true,
        };
      }
    });
  }

  private async handleConnect(args: { url: string }) {
    const documentId = extractDocumentId(args.url);
    const client = this.getDocsClient();

    let meta;
    try {
      meta = await client.getMetadata(documentId);
    } catch (error) {
      const isPermissionError =
        error instanceof Error &&
        /403|forbidden|permission|access/i.test(error.message);

      if (isPermissionError) {
        const email = getServiceAccountEmail();
        const emailLine = email
          ? `  ${email}`
          : '  （サービスアカウントのメールアドレスを取得できませんでした）';
        throw new Error(
          `このドキュメントにアクセスできません。\n` +
            `以下のサービスアカウントに「編集者」として共有してください:\n\n` +
            `${emailLine}\n\n` +
            `共有手順:\n` +
            `  1. ドキュメントを開く → ${args.url}\n` +
            `  2. 右上「共有」ボタンをクリック\n` +
            `  3. 上記メールアドレスを入力して「編集者」で共有\n` +
            `  4. 再度 connect_document を実行`
        );
      }
      throw error;
    }

    connection = {
      documentId,
      documentUrl: args.url,
      title: meta.title,
      connectedAt: new Date().toISOString(),
    };

    return {
      content: [
        {
          type: 'text',
          text: `ドキュメント「${meta.title}」に接続しました。`,
        },
      ],
    };
  }

  private handleDisconnect() {
    if (!connection) {
      return {
        content: [
          { type: 'text', text: '現在接続中のドキュメントはありません。' },
        ],
      };
    }
    const title = connection.title;
    connection = null;
    return {
      content: [{ type: 'text', text: `「${title}」との接続を解除しました。` }],
    };
  }

  private async handleGetInfo() {
    const conn = requireConnection();
    const client = this.getDocsClient();
    const meta = await client.getMetadata(conn.documentId);
    return {
      content: [
        {
          type: 'text',
          text: `タイトル: ${meta.title}\n本文末尾インデックス: ${meta.bodyEndIndex}`,
        },
      ],
    };
  }

  private async handleRead() {
    const conn = requireConnection();
    const client = this.getDocsClient();
    const text = await client.readPlainText(conn.documentId);
    return {
      content: [{ type: 'text', text: text.length > 0 ? text : '（本文なし）' }],
    };
  }

  private async handleUpdate(args: {
    text: string;
    mode?: 'replace' | 'append';
  }) {
    const conn = requireConnection();
    const client = this.getDocsClient();
    const mode = args.mode ?? 'replace';

    if (mode === 'append') {
      await client.appendText(conn.documentId, args.text);
    } else {
      await client.replaceAllText(conn.documentId, args.text);
    }

    return {
      content: [
        {
          type: 'text',
          text: `更新完了（mode: ${mode}, ${args.text.length} 文字）`,
        },
      ],
    };
  }

  async run() {
    const transport = new StdioServerTransport();
    await this.server.connect(transport);
    console.error('MCP Google Document Server running on stdio');

    process.on('SIGINT', () => {
      console.error('Received SIGINT, shutting down...');
      process.exit(0);
    });

    process.on('SIGTERM', () => {
      console.error('Received SIGTERM, shutting down...');
      process.exit(0);
    });
  }
}

async function main() {
  const server = new DocumentMCPServer();
  await server.run();
}

main().catch((error) => {
  console.error('Server error:', error);
  process.exit(1);
});
