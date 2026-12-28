import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import vm from "node:vm";
import { JSDOM } from "jsdom";
import { describe, expect, it, vi } from "vitest";

const extensionRoot = resolve(process.cwd(), "extensions", "LeerRegistro");

function readExtensionFile(name: string): string {
  return readFileSync(resolve(extensionRoot, name), "utf8");
}

function makeVisible(window: JSDOM["window"]): void {
  Object.defineProperty(window.HTMLElement.prototype, "getClientRects", {
    configurable: true,
    value: () => [{ width: 1, height: 1 }],
  });
}

describe("LeerRegistro partial results", () => {
  it("keeps successful sources when BCR cannot be collected", async () => {
    let listener:
      | ((message: unknown, sender: unknown, sendResponse: (value: unknown) => void) => boolean)
      | undefined;
    const collectorTypes: string[] = [];
    const chrome = {
      runtime: {
        onMessage: {
          addListener: vi.fn((callback) => {
            listener = callback;
          }),
        },
      },
      scripting: {
        executeScript: vi.fn(),
      },
      tabs: {
        query: vi.fn(async ({ url }: { url: string }) => [
          { id: url.includes("contica.app") ? 2 : 1 },
        ]),
        create: vi.fn(async () => ({ id: 3, status: "complete" })),
        get: vi.fn(async (id: number) => ({ id, status: "complete" })),
        remove: vi.fn(async () => undefined),
        onUpdated: {
          addListener: vi.fn(),
          removeListener: vi.fn(),
        },
        sendMessage: vi.fn(async (_tabId: number, message: { type: string }) => {
          collectorTypes.push(message.type);
          if (message.type === "LR_PING") return { ok: true };
          if (message.type === "LR_COLLECT_BCR") {
            throw new Error("BCR no disponible");
          }
          if (message.type === "LR_COLLECT_CONTICA_CURRENT") {
            return { ok: true, data: { r08: 1250, t11: null } };
          }
          if (message.type === "LR_COLLECT_TIEMPOS") {
            return {
              ok: true,
              data: { total: 875, reportDate: "2026-12-21" },
            };
          }
          throw new Error(`Mensaje inesperado: ${message.type}`);
        }),
      },
    };
    const context = vm.createContext({
      chrome,
      clearTimeout,
      console,
      Error,
      Map,
      Promise,
      setTimeout,
    });
    vm.runInContext(readExtensionFile("background.js"), context);

    expect(listener).toBeTypeOf("function");
    const response = await new Promise<Record<string, unknown>>((resolveResponse) => {
      listener?.(
        { type: "LR_COLLECT_ALL", mode: "current" },
        {},
        (value) => resolveResponse(value as Record<string, unknown>),
      );
    });

    expect(response.ok).toBe(true);
    expect(response.data).toMatchObject({
      r08: 1250,
      t11: null,
      tucan: null,
      tiempos: 875,
      errors: { bcr: "BCR no disponible", contica: null, tiempos: null },
    });
    expect(collectorTypes).toContain("LR_COLLECT_CONTICA_CURRENT");
  });

  it("uses the open Contica cash box for popup collection", async () => {
    const dom = new JSDOM(
      `<!doctype html><html><body>
        <div class="drp-date-filter">
          <button class="drp-toggle-btn">Últimos 7 días</button>
        </div>
        <select id="bitacora-order-by">
          <option value="closing_date" selected>Fecha de cierre descendente</option>
        </select>
        <div class="bootstrap-select">
          <button data-id="bitacora-order-by">Fecha de cierre descendente</button>
        </div>
        <form class="report-filters"><button id="search" type="submit" aria-label="Buscar">Buscar</button></form>
        <table>
          <thead><tr><th>Fecha de apertura</th><th>Fecha de cierre</th><th>Acciones</th></tr></thead>
          <tbody>
            <tr><td>20/12/2026 08:00</td><td>20/12/2026 16:00</td><td><button id="closed-view">Ver</button></td></tr>
            <tr><td>21/12/2026 08:00</td><td>-</td><td><button id="current-view">Ver</button></td></tr>
          </tbody>
        </table>
      </body></html>`,
      {
        runScripts: "outside-only",
        url: "https://contica.app/app/modules/cierre/index.php?tt=adm",
      },
    );
    makeVisible(dom.window);
    let listener:
      | ((message: { type: string; requestedAt: number }, sender: unknown, sendResponse: (value: unknown) => void) => boolean)
      | undefined;
    Object.defineProperty(dom.window, "chrome", {
      configurable: true,
      value: {
        runtime: {
          onMessage: {
            addListener: vi.fn((callback) => {
              listener = callback;
            }),
          },
        },
      },
    });
    dom.window.eval(readExtensionFile("core.js"));
    dom.window.eval(readExtensionFile("contica-content.js"));
    const search = dom.window.document.querySelector<HTMLButtonElement>("#search");
    search?.addEventListener("click", (event) => {
      event.preventDefault();
      search.disabled = true;
      dom.window.setTimeout(() => {
        search.disabled = false;
      }, 0);
    });
    const closedView = dom.window.document.querySelector<HTMLButtonElement>("#closed-view");
    const currentView = dom.window.document.querySelector<HTMLButtonElement>("#current-view");
    const closedClick = vi.fn();
    closedView?.addEventListener("click", closedClick);
    currentView?.addEventListener("click", () => {
      const section = dom.window.document.createElement("section");
      section.id = "transacciones_producto";
      section.innerHTML = `
        <table><tbody>
          <tr><td>TUCAN</td><td>1</td><td>₡1.250,00</td></tr>
        </tbody></table>`;
      dom.window.document.body.appendChild(section);
    });

    expect(listener).toBeTypeOf("function");
    const response = await new Promise<Record<string, unknown>>((resolveResponse) => {
      listener?.(
        {
          type: "LR_COLLECT_CONTICA_CURRENT",
          requestedAt: new Date(2026, 11, 21, 12).getTime(),
        },
        {},
        (value) => resolveResponse(value as Record<string, unknown>),
      );
    });

    expect(response).toEqual({ ok: true, data: { r08: 1250, t11: null } });
    expect(closedClick).not.toHaveBeenCalled();
    dom.window.close();
  });

  it("clears only unavailable fields when Cargar datos receives partial values", async () => {
    const dom = new JSDOM(
      `<!doctype html><html><body>
        <section>
          <h4>Verificación Contica / Tucan / Tiempos</h4>
          <div><div></div></div>
          <label>R08 <input value="999"></label>
          <label>T11 <input value="999"></label>
          <label>Tucan <input value="999"></label>
          <label>Tiempos <input value="999"></label>
        </section>
      </body></html>`,
      {
        runScripts: "outside-only",
        url: "https://www.timemaster.es/#fondogeneral",
      },
    );
    makeVisible(dom.window);
    const sendMessage = vi.fn(async () => ({
      ok: true,
      data: {
        r08: 100,
        t11: null,
        tucan: 300,
        tiempos: null,
        reportDate: "2026-12-21",
        errors: {},
      },
    }));
    Object.defineProperty(dom.window, "chrome", {
      configurable: true,
      value: {
        runtime: {
          onMessage: { addListener: vi.fn() },
          sendMessage,
        },
      },
    });
    dom.window.eval(readExtensionFile("core.js"));
    dom.window.eval(readExtensionFile("timemaster-content.js"));

    const button = dom.window.document.querySelector<HTMLButtonElement>(
      "#leer-registro-cargar-datos",
    );
    expect(button).not.toBeNull();
    button?.click();

    await vi.waitFor(() => {
      expect(button?.disabled).toBe(false);
      expect(sendMessage).toHaveBeenCalledWith({
        type: "LR_COLLECT_ALL",
        mode: "closed",
      });
    });
    const values = Array.from(
      dom.window.document.querySelectorAll<HTMLInputElement>("section input"),
      (input) => input.value,
    );
    expect(values).toEqual(["100", "", "300", ""]);
    expect(dom.window.document.querySelector("#leer-registro-estado")?.textContent).toContain(
      "2 de 4 datos disponibles",
    );
    dom.window.close();
  });

  it("shows partial values and leaves missing popup rows empty", async () => {
    const html = readExtensionFile("popup.html").replace(
      '<script src="popup.js"></script>',
      "",
    );
    const dom = new JSDOM(html, { runScripts: "outside-only" });
    Object.defineProperty(dom.window, "chrome", {
      configurable: true,
      value: {
        runtime: {
          sendMessage: vi.fn(async () => ({
            ok: true,
            data: {
              r08: 100,
              t11: null,
              tucan: 300,
              tiempos: null,
              reportDate: "2026-12-21",
              errors: { contica: "T11 no disponible" },
            },
          })),
        },
      },
    });
    dom.window.eval(readExtensionFile("popup.js"));

    await vi.waitFor(() => {
      expect(dom.window.document.querySelector("#status")?.textContent).toContain(
        "2 de 4 datos obtenidos",
      );
    });
    expect(dom.window.document.querySelector("#value-r08")?.textContent).not.toBe("");
    expect(dom.window.document.querySelector("#value-t11")?.textContent).toBe("");
    expect(dom.window.document.querySelector("#value-tucan")?.textContent).not.toBe("");
    expect(dom.window.document.querySelector("#value-tiempos")?.textContent).toBe("");
    expect(dom.window.document.querySelector("#error-details")?.hasAttribute("hidden")).toBe(
      false,
    );
    dom.window.close();
  });
});
