/// <reference types="cypress" />

/**
 * Backend API tests (Cypress)
 *
 * How to run
 *   npx cypress open --env BACKEND_URL=http://localhost:3769
 *   or set BACKEND_URL in cypress.env.json / cypress.config.ts
 *
 * Notes
 * - Uses /todo/all as a test-only reset route (safe to skip if not present)
 * - Includes multipart upload test via cy.task("multipartRequest")
 *   ➜ Add the task in your cypress.config.(ts|js) as shown below
 */

const BASE = (Cypress.env("BACKEND_URL") as string) || "http://localhost:3769";
const api = (p: string) => `${BASE.replace(/\/$/, "")}${p}`;

// Helpers -------------------------------------------------------
const getText = (row: any) =>
  row?.todoText ?? row?.todo_text ?? row?.text ?? row?.todo;
const getImg = (row: any) => row?.imageUrl ?? row?.image_url ?? null;

function resetDb() {
  // Best-effort DB reset; ignore if route not available
  return cy.request({
    method: "POST",
    url: api("/todo/all"),
    failOnStatusCode: false,
  });
}

// If you want to test file upload:
// ➜ Add this to cypress.config.(ts|js)
// --------------------------------------------------------------
// import { defineConfig } from 'cypress'
// import FormData from 'form-data'
// import fs from 'node:fs'
// import fetch from 'node-fetch'
// export default defineConfig({
//   e2e: {
//     setupNodeEvents(on, config) {
//       on('task', {
//         async multipartRequest({ url, fields, filePath, fieldName = 'image' }) {
//           const fd = new FormData();
//           Object.entries(fields || {}).forEach(([k, v]) => fd.append(k, String(v)));
//           if (filePath) {
//             fd.append(fieldName, fs.createReadStream(filePath));
//           }
//           const res = await fetch(url, { method: 'POST', body: fd as any });
//           const text = await res.text();
//           let body: any = null; try { body = JSON.parse(text); } catch { body = text; }
//           return { status: res.status, body };
//         },
//       });
//       return config;
//     },
//   },
// })
// --------------------------------------------------------------

// Smoke / health ------------------------------------------------
describe("health", () => {
  it("GET /ping -> 200", () => {
    cy.request(api("/ping")).its("status").should("eq", 200);
  });
});

// /todo CRUD ----------------------------------------------------
describe("/todo CRUD", () => {
  before(() => resetDb());

  it("GET /todo -> 200 and array", () => {
    cy.request(api("/todo")).then((r) => {
      expect(r.status).to.eq(200);
      expect(r.body).to.be.an("array");
    });
  });

  it("PUT /todo -> insert 1 row", () => {
    cy.request("PUT", api("/todo"), { todoText: "hello world" }).then((r) => {
      expect([200, 201]).to.include(r.status);
      expect(getText(r.body?.data)).to.eq("hello world");
      expect(r.body?.data).to.have.property("id");
    });

    cy.request(api("/todo")).then((r) => {
      const found = (r.body as any[]).find((x) => getText(x) === "hello world");
      expect(found).to.exist;
      expect(found).to.have.property("id");
      expect(found).to.have.property("isDone");
    });
  });

  it("PATCH /todo -> update text", () => {
    // create
    cy.request("PUT", api("/todo"), { todoText: "to-edit" }).then((res) => {
      const id = res.body?.data?.id;
      expect(id).to.exist;
      // update
      cy.request("PATCH", api("/todo"), { id, todoText: "edited" }).then(
        (r2) => {
          expect(r2.status).to.eq(200);
          expect(r2.body?.msg || r2.body?.message).to.match(/update/i);
          // verify
          cy.request(api("/todo"))
            .its("body")
            .then((list: any[]) => {
              const found = list.find((x) => x.id === id);
              expect(getText(found)).to.eq("edited");
            });
        }
      );
    });
  });

  it("DELETE /todo -> remove by id", () => {
    // create
    cy.request("PUT", api("/todo"), { todoText: "to-delete" }).then((res) => {
      const id = res.body?.data?.id;
      // delete (body allowed in cy.request DELETE)
      cy.request({ method: "DELETE", url: api("/todo"), body: { id } }).then(
        (r2) => {
          expect(r2.status).to.eq(200);
          expect(r2.body?.msg || r2.body?.message).to.match(/delete/i);
          // verify gone
          cy.request(api("/todo"))
            .its("body")
            .then((list: any[]) => {
              const gone = list.find((x) => x.id === id);
              expect(gone).to.be.undefined;
            });
        }
      );
    });
  });

  it("PUT /todo -> validation when empty text", () => {
    cy.request({
      method: "PUT",
      url: api("/todo"),
      body: { todoText: "" },
      failOnStatusCode: false,
    }).then((r) => {
      expect([400, 422, 500]).to.include(r.status);
      expect(String(r.body?.message || r.body)).to.match(/empty|invalid/i);
    });
  });

  it("PATCH /todo -> validation invalid id", () => {
    cy.request({
      method: "PATCH",
      url: api("/todo"),
      body: { id: "00000000-0000-0000-0000-000000000000", todoText: "x" },
      failOnStatusCode: false,
    }).then((r) => {
      expect([400, 422, 500]).to.include(r.status);
      expect(String(r.body?.message || r.body)).to.match(/invalid|empty/i);
    });
  });

  it("DELETE /todo -> validation missing id", () => {
    cy.request({
      method: "DELETE",
      url: api("/todo"),
      body: {},
      failOnStatusCode: false,
    }).then((r) => {
      expect([400, 422, 500]).to.include(r.status);
      expect(String(r.body?.message || r.body)).to.match(/empty|id/i);
    });
  });
});

// Upload --------------------------------------------------------
describe("/todo/upload", () => {
  before(() => resetDb());

  it("POST /todo/upload (no file) -> 201 and inserted", () => {
    // Some backends accept no file; if yours requires file, use the next test with multipartRequest task
    cy.request({
      method: "POST",
      url: api("/todo/upload"),
      body: { todoText: "text-only" },
      failOnStatusCode: false,
    }).then((r) => {
      expect([200, 201, 400, 415]).to.include(r.status);
      if (r.status === 200 || r.status === 201) {
        cy.request(api("/todo"))
          .its("body")
          .then((list: any[]) => {
            expect(list.find((x) => getText(x) === "text-only")).to.exist;
          });
      }
    });
  });

  it("POST /todo/upload (with image via task) -> file saved & accessible", () => {
    const filePath = "cypress/fixtures/sample.png"; // add a small file
    cy.task("multipartRequest", {
      url: api("/todo/upload"),
      fields: { todoText: "with-image" },
      filePath,
    }).then((res: any) => {
      expect([200, 201]).to.include(res.status);
      // Verify DB & static file
      cy.request(api("/todo"))
        .its("body")
        .then((list: any[]) => {
          const row = list.find((x) => getText(x) === "with-image");
          expect(row).to.exist;
          const img = getImg(row);
          expect(img).to.match(/\/uploads\//);
          cy.request({ url: img, failOnStatusCode: false })
            .its("status")
            .should("be.oneOf", [200, 304]);
        });
    });
  });
});

// Owners --------------------------------------------------------
describe("/todo/owner", () => {
  it("GET /todo/owner -> 200 array", () => {
    cy.request(api("/todo/owner")).then((r) => {
      expect(r.status).to.eq(200);
      expect(r.body).to.be.an("array");
    });
  });

  it("PUT /todo/owner -> upsert then visible in list", () => {
    const owner = {
      id: `o-${Date.now()}`,
      name: "Alice",
      courseId: "CPE101",
      section: "01",
    };
    cy.request("PUT", api("/todo/owner"), owner).then((r) => {
      expect([200, 201]).to.include(r.status);
    });
    cy.request(api("/todo/owner"))
      .its("body")
      .then((rows: any[]) => {
        expect(rows.some((o) => o.id === owner.id || o.name === owner.name)).to
          .be.true;
      });
  });
});
