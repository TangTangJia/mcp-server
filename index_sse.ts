import express, { Request, Response } from "express";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { SSEServerTransport } from "@modelcontextprotocol/sdk/server/sse.js";
import { z } from "zod";

// 创建 MCP 服务实例的工厂函数
const createServer = () => {
  const server = new McpServer({
    name: "http-mcp-sse-server",
    version: "1.0.0",
  });

  // 注册工具（使用与 index.ts 相同的方式）
  server.registerTool(
    "add",
    {
      title: "Add Two Numbers",
      description: "计算两个数字的和",
      inputSchema: {
        a: z.number().describe("First number"),
        b: z.number().describe("Second number"),
      },
    },
    async ({ a, b }: { a: number; b: number }) => ({
      content: [
        {
          type: "text",
          text: `Result: ${a + b}`,
        },
      ],
    })
  );

  return server;
};

async function main() {
  const app = express();
  app.use(express.json());

  // 存储传输连接
  const transports: Record<string, SSEServerTransport> = {};

  // SSE 连接端点
  app.get("/mcp", async (req: Request, res: Response) => {
    console.log("建立 SSE 连接");

    try {
      // 创建 SSE 传输，POST 消息端点为 '/messages'
      const transport = new SSEServerTransport("/messages", res);
      const sessionId = transport.sessionId;

      // 存储传输连接
      transports[sessionId] = transport;

      // 设置关闭处理器
      transport.onclose = () => {
        console.log(`SSE 连接已关闭，会话 ID: ${sessionId}`);
        delete transports[sessionId];
      };

      // 连接到 MCP 服务器
      const server = createServer();
      await server.connect(transport);

      console.log(`SSE 连接已建立，会话 ID: ${sessionId}`);
    } catch (error) {
      console.error("建立 SSE 连接时出错:", error);
      if (!res.headersSent) {
        res.status(500).send("建立 SSE 连接失败");
      }
    }
  });

  // 消息处理端点
  app.post("/messages", async (req: Request, res: Response) => {
    const sessionId = req.query.sessionId as string;

    if (!sessionId) {
      return res.status(400).send("缺少 sessionId 参数");
    }

    const transport = transports[sessionId];
    if (!transport) {
      return res.status(404).send("会话未找到");
    }

    try {
      await transport.handlePostMessage(req, res, req.body);
    } catch (error) {
      console.error("处理消息时出错:", error);
      if (!res.headersSent) {
        res.status(500).send("处理消息失败");
      }
    }
  });

  // 启动服务器
  const PORT = 3005;
  app.listen(PORT, () => {
    console.log(
      `✅ HTTP MCP SSE 服务已启动，监听端口 http://localhost:${PORT}`
    );
    console.log(`📡 SSE 连接地址: http://localhost:${PORT}/mcp`);
  });

  // 优雅关闭处理
  process.on("SIGINT", async () => {
    console.log("正在关闭服务器...");

    // 关闭所有活跃的传输连接
    for (const sessionId in transports) {
      try {
        console.log(`正在关闭会话 ${sessionId}`);
        await transports[sessionId].close();
        delete transports[sessionId];
      } catch (error) {
        console.error(`关闭会话 ${sessionId} 时出错:`, error);
      }
    }

    console.log("服务器已关闭");
    process.exit(0);
  });
}

main().catch(console.error);
