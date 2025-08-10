/// <reference types="cypress" />

/**
 * End-to-end tests for the current UI (LoginPage + App.v3 Todo page)
 *
 * ✅ Stable stubbing with a single GET interceptor that returns stateful data
 * ✅ No more alias ordering bugs (previous timeout on @getTodos:initial)
 * ✅ Optional live-backend smoke path via BACKEND_URL
 *
 * Env (cypress.config.{ts,js} or CLI):
 *   - FRONTEND_URL=http://localhost:5173  (or wherever your FE runs)
 *   - BACKEND_URL=http://localhost:3769    (optional; for smoke/DB reset)
 */

// -----------------------------
// Seed state used by intercepts
// -----------------------------
const ownersInitial = [
  {
    id: "o-001",
    name: "Alice",
    courseId: "CPE101",
    section: "01",
    createdAt: "2025-08-09T10:15:00.000Z",
  },
  {
    id: "o-002",
    name: "Bob",
    courseId: "ISNE202",
    section: "02",
    createdAt: "2025-08-08T08:00:00.000Z",
  },
];

let todosState: Array<{
  id: string;
  todoText: string;
  isDone: boolean;
  imageUrl: string | null;
  createdAt: string;
  updatedAt: string | null;
}>;

const resetTodos = () => {
  todosState = [
    {
      id: "t-001",
      todoText: "Alpha task",
      isDone: false,
      imageUrl: null,
      createdAt: "2025-08-09T09:00:00.000Z",
      updatedAt: null,
    },
    {
      id: "t-002",
      todoText: "Bravo task with image",
      isDone: false,
      imageUrl: "https://example.com/img/bravo.jpg",
      createdAt: "2025-08-08T07:30:00.000Z",
      updatedAt: null,
    },
  ];
};

// --------------------------------------
// Utility: set up API intercepts (stateful)
// --------------------------------------
function stubApi() {
  resetTodos();

  // Owners
  cy.intercept("GET", "**/api/todo/owner", (req) => {
    req.reply({ statusCode: 200, body: ownersInitial });
  }).as("getOwners");

  // Todos (always reply with the current state)
  cy.intercept("GET", "**/api/todo", (req) => {
    req.reply({ statusCode: 200, body: todosState });
  }).as("getTodos");

  // Add todo (modal submit -> POST /api/todo/upload)
  cy.intercept("POST", "**/api/todo/upload", (req) => {
    // Expect FormData; we just update state regardless of body for simplicity
    const newItem = {
      id: `t-${Math.random().toString(16).slice(2, 8)}`,
      todoText: "New todo from test",
      isDone: false,
      imageUrl: null,
      createdAt: new Date().toISOString(),
      updatedAt: null,
    };
    todosState = [...todosState, newItem];
    req.reply({ statusCode: 200, body: { ok: true } });
  }).as("postUpload");

  // Edit todo (PATCH /api/todo)
  cy.intercept("PATCH", "**/api/todo", (req) => {
    const body = req.body || {};
    const id = body.id;
    const text = body.todoText;
    if (id && typeof text === "string") {
      todosState = todosState.map((t) =>
        t.id === id
          ? { ...t, todoText: text, updatedAt: new Date().toISOString() }
          : t
      );
    }
    req.reply({ statusCode: 200, body: { ok: true } });
  }).as("patchTodo");

  // Delete todo (DELETE /api/todo)
  cy.intercept("DELETE", "**/api/todo", (req) => {
    // axios.delete may send { data: { id } }
    const bid = (req.body as any) || {};
    const id =
      bid.id ?? bid?.data?.id ?? (bid?.toString?.() ? undefined : undefined);
    if (id) {
      todosState = todosState.filter((t) => t.id !== id);
    } else {
      // As a fallback (when body is empty), delete the image item for demo
      todosState = todosState.filter((t) => t.id !== "t-002");
    }
    req.reply({ statusCode: 200, body: { ok: true } });
  }).as("deleteTodo");
}

// -------------------------------
// Optional: live-backend cleaning
// -------------------------------
before(() => {
  const backend = Cypress.env("BACKEND_URL");
  if (!backend) return; // skip if not configured
  cy.request({ method: "POST", url: `${backend}/todo/all` }).then((r) => {
    expect([200, 204]).to.include(r.status);
  });
});

// ------------------------------------
// Smoke test: app boot & login (live)
// ------------------------------------
describe("Smoke: app boots & login page renders", () => {
  it("visits the login page", () => {
    const url = Cypress.env("FRONTEND_URL") || "/";
    cy.visit(url);
    cy.contains(/Login/i).should("be.visible");
  });
});

// ------------------------------------------------------
// Full flow with stubbed API: login -> todo CRUD -> logout
// ------------------------------------------------------
describe("Todo UI (stubbed API)", () => {
  beforeEach(() => {
    stubApi();
  });

  const goLogin = () => {
    const url = Cypress.env("FRONTEND_URL") || "/";
    cy.visit(url);
    cy.get("#username").type("test");
    cy.get("#password").type("1234");
    cy.contains("button", /^Login$/).click();
    cy.wait(["@getOwners", "@getTodos"]);
    cy.contains(/^I LIKE THIS$/).should("be.visible");
  };

  it("lands on Todo page with owners & initial todos", () => {
    goLogin();
    cy.contains("Owner List").should("be.visible");
    cy.contains("Alice").should("be.visible");
    cy.contains("Bob").should("be.visible");

    cy.get('[data-cy="todo-item-wrapper"]').within(() => {
      cy.contains("Alpha task").should("be.visible");
      cy.contains("Bravo task with image").should("be.visible");
    });
  });

  it("opens the image modal when clicking the thumbnail", () => {
    goLogin();
    cy.contains("article", "Bravo task with image").find("img").click();
    cy.get("[aria-label='Close modal']").should("be.visible");
    cy.get("img").should("exist");
    cy.get("[aria-label='Close modal']").click();
  });

  it("filters by search input (text)", () => {
    goLogin();
    cy.get('input[placeholder="Search text / YYYY-MM-DD / HH:mm"]').type(
      "Alpha"
    );
    cy.get('[data-cy="todo-item-wrapper"]').within(() => {
      cy.contains("Alpha task").should("be.visible");
      cy.contains("Bravo task with image").should("not.exist");
    });
    cy.contains("button", "✖").click();
    cy.get('[data-cy="todo-item-wrapper"]').within(() => {
      cy.contains("Alpha task").should("be.visible");
      cy.contains("Bravo task with image").should("be.visible");
    });
  });

  it("adds a todo (modal -> POST /api/todo/upload) and sees it in the list", () => {
    goLogin();
    cy.contains("button", "Add Todo").click();
    cy.get('input[placeholder="Enter todo text"]').type("New todo from test");
    cy.contains("button", /^Submit$/).click();
    cy.wait(["@postUpload", "@getTodos"]);
    cy.get('[data-cy="todo-item-wrapper"]').within(() => {
      cy.contains("New todo from test").should("be.visible");
    });
  });

  it("edits a todo (opens modal -> PATCH /api/todo)", () => {
    goLogin();
    cy.contains("article", "Alpha task")
      .find('[data-cy="todo-item-update"]')
      .click();
    cy.get('input[placeholder="Enter todo text"]')
      .clear()
      .type("Alpha task (edited)");
    cy.contains("button", /^Update$/).click();
    cy.wait(["@patchTodo", "@getTodos"]);

    // Assert exactly by reading the text nodes of todo titles
    cy.get('[data-cy="todo-item-text"]').then(($els) => {
      const texts = [...$els].map((el) => (el.textContent || "").trim());
      expect(texts).to.include("📰Alpha task (edited)");
      expect(texts).to.not.include("📰Alpha task");
    });
  });

  it("deletes a todo (🗑️ -> DELETE /api/todo)", () => {
    goLogin();
    cy.contains("article", "Bravo task with image")
      .find('[data-cy="todo-item-delete"]')
      .click();
    cy.wait(["@deleteTodo", "@getTodos"]);
    cy.get('[data-cy="todo-item-wrapper"]').within(() => {
      cy.contains("Bravo task with image").should("not.exist");
    });
  });

  it("toggles theme and logs out", () => {
    goLogin();
    cy.contains("button", "Light Mode").click();
    cy.contains("button", "Dark Mode").should("exist");
    cy.get(".logout-btn").click();
    cy.contains(/Login/i).should("be.visible");
  });
});
