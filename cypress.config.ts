// import { defineConfig } from "cypress";
// import "dotenv/config";

// export default defineConfig({
//   e2e: {
//     setupNodeEvents(on, config) {
//       config.env = config.env || {};
//       // you could extract only specific variables and rename them if necessary
//       config.env.FRONTEND_URL = process.env.FRONTEND_URL;
//       config.env.BACKEND_URL = process.env.BACKEND_URL;
//       console.log("Extended config.env with process.env");
//       return config;
//     },
//   },
// });
// cypress.config.ts
import { defineConfig } from "cypress";
import fs from "node:fs";
import path from "node:path";
import FormData from "form-data";
import fetch from "node-fetch";
import * as dotenv from "dotenv";

// โหลด FRONTEND_URL / BACKEND_URL ถ้ามีไฟล์ .env.test
dotenv.config({ path: ".env.test" });

export default defineConfig({
  e2e: {
    setupNodeEvents(on, config) {
      on("task", {
        async multipartRequest({
          url,
          fields = {},
          filePath,
          fieldName = "image",
        }: {
          url: string;
          fields?: Record<string, unknown>;
          filePath?: string;
          fieldName?: string;
        }) {
          // สร้างไฟล์ dummy ถ้า path ที่ให้มายังไม่มีไฟล์จริง
          if (filePath && !fs.existsSync(filePath)) {
            const abs = path.resolve(filePath);
            fs.mkdirSync(path.dirname(abs), { recursive: true });
            fs.writeFileSync(abs, Buffer.from([0x89, 0x50, 0x4e, 0x47])); // PNG header
            filePath = abs;
          }

          const fd = new FormData();
          Object.entries(fields).forEach(([k, v]) => fd.append(k, String(v)));
          if (filePath) fd.append(fieldName, fs.createReadStream(filePath));

          const res = await fetch(url, { method: "POST", body: fd as any });
          const text = await res.text();
          let body: any;
          try {
            body = JSON.parse(text);
          } catch {
            body = text;
          }
          return { status: res.status, body };
        },
      });

      return config;
    },

    specPattern: "cypress/e2e/**/*.cy.ts",

    baseUrl: process.env.FRONTEND_URL || "http://localhost:5173",

    env: {
      FRONTEND_URL: process.env.FRONTEND_URL || "http://localhost:5173",
      BACKEND_URL: process.env.BACKEND_URL || "http://localhost:3769",
    },
  },
});
