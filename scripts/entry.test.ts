import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { checkEntry, checkUrl, urlHoles } from "./entry.ts";

const base = {
  id: "notion", registry: "com.notion/mcp", url: "https://mcp.notion.com/mcp", name: "Notion",
  landing: { es: "Notion" }, color: "#FFFFFF", tagline: "Pages, databases and comments",
  description: "Notion's official MCP server.", settings: [], trustedLogin: [],
};
const con = (over: Record<string, unknown>) => ({ ...base, ...over });

test("una entrada completa vale, y registry y landing son opcionales", () => {
  assert.deepEqual(checkEntry(base), []);
  const { registry, landing, ...sin } = base;
  assert.deepEqual(checkEntry(sin), []);
});

test("el id: formato, reservados y el prefijo de los MCP propios", () => {
  for (const id of ["Notion", "1abc", "a_b", "x".repeat(21), "context", "scheduler", "mcp", "google", "slack", "github", "mcp-full"]) {
    assert.notDeepEqual(checkEntry(con({ id })), [], id);
  }
  assert.deepEqual(checkEntry(con({ id: "a-1" })), []);
});

test("la URL: https, sin credenciales, sin fragmento y sin hosts privados", () => {
  assert.equal(checkUrl("https://mcp.stripe.com"), null);
  for (const u of ["http://mcp.x.com/mcp", "https://u:p@mcp.x.com/mcp", "https://mcp.x.com/mcp#a", "https://localhost/mcp",
    "https://127.0.0.1/mcp", "https://10.0.0.1/mcp", "https://192.168.1.1/mcp", "https://[::1]/mcp", "https://x.internal/mcp", "nada"]) {
    assert.notEqual(checkUrl(u), null, u);
  }
});

test("la URL no se normaliza: la entrada guarda lo que se escribió", () => {
  // checkEntry no reescribe nada: valida y nada más. Un cambio de URL cambia la identidad del conector.
  const e = con({ url: "https://mcp.stripe.com" });
  assert.deepEqual(checkEntry(e), []);
  assert.equal(e.url, "https://mcp.stripe.com");
});

test("textos: obligatorios y con tope", () => {
  for (const [k, n] of [["name", 41], ["tagline", 61], ["description", 301]] as const) {
    assert.notDeepEqual(checkEntry(con({ [k]: "x".repeat(n) })), [], k);
    assert.notDeepEqual(checkEntry(con({ [k]: "" })), [], k);
  }
  assert.notDeepEqual(checkEntry(con({ landing: { es: "x".repeat(81) } })), []);
  assert.notDeepEqual(checkEntry(con({ landing: { en: "Notion" } })), []);
});

test("el color es #RRGGBB en mayúsculas", () => {
  assert.notDeepEqual(checkEntry(con({ color: "#fff" })), []);
  assert.notDeepEqual(checkEntry(con({ color: "white" })), []);
});

test("settings: el Client ID sin secret; ninguna otra variable", () => {
  assert.deepEqual(checkEntry(con({ settings: [{ field: "clientId", variable: "MCP_FIXED_CLIENT_ID" }] })), []);
  for (const variable of ["BASE_URL", "CLIENT_SECRET", "MCP_FIXED_CLIENT_SECRET", "MCP_FIXED_URL"]) {
    assert.notDeepEqual(checkEntry(con({ settings: [{ field: "clientId", variable }] })), [], variable);
  }
  assert.notDeepEqual(checkEntry(con({ settings: [{ field: "client id", variable: "MCP_FIXED_CLIENT_ID" }] })), []);
});

test("una clave desconocida se rechaza", () => {
  assert.notDeepEqual(checkEntry(con({ secrets: { A: "b" } })), []);
});

test("registry con su formato", () => {
  assert.notDeepEqual(checkEntry(con({ registry: "notion" })), []);
});

const cliente = [{ field: "clientId", variable: "MCP_FIXED_CLIENT_ID" }];

test("trustedLogin son issuers https exactos, y piden un cliente", () => {
  assert.deepEqual(checkEntry(con({ settings: cliente, trustedLogin: ["https://github.com/login/oauth"] })), []);
  for (const t of ["github.com", "http://github.com/login/oauth", "https://u:p@github.com/x", "https://github.com/x#y",
    "https://localhost/x"]) {
    assert.notDeepEqual(checkEntry(con({ settings: cliente, trustedLogin: [t] })), [], t);
  }
  assert.notDeepEqual(checkEntry(con({ trustedLogin: ["https://github.com/login/oauth"] })), []);
});

test("settings acepta el Client secret, siempre como secret", () => {
  const ok = [...cliente, { field: "clientSecret", variable: "MCP_FIXED_CLIENT_SECRET", secret: true }];
  assert.deepEqual(checkEntry(con({ settings: ok })), []);
  assert.notDeepEqual(checkEntry(con({ settings: [{ field: "clientSecret", variable: "MCP_FIXED_CLIENT_SECRET" }] })), []);
  assert.notDeepEqual(checkEntry(con({ settings: [{ field: "x", variable: "MCP_FIXED_CLIENT_ID", secret: true }] })), []);
  assert.notDeepEqual(checkEntry(con({ settings: [{ field: "x", variable: "MCP_FIXED_CLIENT_SECRET", secret: false }] })), []);
});

test("github vuelve a estar reservado: es el gatekeeper nativo de nouter (v4)", () => {
  assert.notDeepEqual(checkEntry(con({ id: "github", settings: cliente, trustedLogin: ["https://github.com/login/oauth"] })), []);
});

test("salesforce queda reservado: es el gatekeeper nativo de nouter", () => {
  assert.notDeepEqual(checkEntry(con({ id: "salesforce", settings: cliente })), []);
});

test("netsuite queda reservado: es el gatekeeper nativo de nouter", () => {
  assert.notDeepEqual(checkEntry(con({ id: "netsuite", settings: cliente })), []);
});

test("algo que no es un objeto", () => {
  for (const raw of [null, [], "x", 1]) assert.notDeepEqual(checkEntry(raw), []);
});

// Un servidor ficticio con la URL de la cuenta: el id netsuite está reservado.
const ns = {
  id: "cuenta", url: "https://{accountId}.suitetalk.api.netsuite.com/services/mcp/v1/all", name: "NetSuite",
  color: "#FFFFFF", tagline: "Records", description: "NetSuite's MCP.", trustedLogin: [],
  settings: [{ field: "accountId", fills: "url" }, { field: "clientId", variable: "MCP_FIXED_CLIENT_ID" }],
};
const nsCon = (over: Record<string, unknown>) => ({ ...ns, ...over });

test("un hueco en la primera etiqueta del host, con su ajuste fills, vale", () => {
  assert.deepEqual(checkEntry(ns), []);
  assert.deepEqual(urlHoles(ns.url), ["accountId"]);
  assert.deepEqual(urlHoles("https://mcp.notion.com/mcp"), []);
});

test("el hueco: uno solo, como primera etiqueta completa del host", () => {
  for (const url of [
    "https://x.{accountId}.netsuite.com/mcp",            // no es la primera etiqueta
    "https://{accountId}x.netsuite.com/mcp",             // no es la etiqueta completa
    "https://{accountId}.netsuite.com/{accountId}",      // fuera del host
    "https://mcp.netsuite.com/mcp?a={accountId}",        // en la query
    "https://{accountId}.{otro}.netsuite.com/mcp",       // dos huecos
    "https://{accountId}/mcp",                           // sin dominio fijo
    "https://{account-id}.netsuite.com/mcp",             // nombre de campo inválido
  ]) assert.notDeepEqual(checkEntry(nsCon({ url })), [], url);
});

test("cada hueco tiene su ajuste fills y cada fills su hueco", () => {
  assert.notDeepEqual(checkEntry(nsCon({ settings: [{ field: "clientId", variable: "MCP_FIXED_CLIENT_ID" }] })), []);
  assert.notDeepEqual(checkEntry(nsCon({ settings: [{ field: "otro", fills: "url" }] })), []);
  assert.notDeepEqual(checkEntry(con({ settings: [{ field: "accountId", fills: "url" }] })), []); // Notion, sin hueco
});

test("un ajuste fills no lleva variable ni secret, y solo llena la url", () => {
  for (const s of [{ field: "accountId", fills: "url", variable: "MCP_FIXED_URL" },
    { field: "accountId", fills: "url", secret: true }, { field: "accountId", fills: "host" }]) {
    assert.notDeepEqual(checkEntry(nsCon({ settings: [s] })), [], JSON.stringify(s));
  }
});

test("la URL con el hueco de ejemplo sigue las reglas de siempre", () => {
  assert.notDeepEqual(checkEntry(nsCon({ url: "http://{accountId}.netsuite.com/mcp" })), []);
  assert.notDeepEqual(checkEntry(nsCon({ url: "https://{accountId}.internal/mcp" })), []);
});

// La batería única de E614 (docs/nouter/trabajo/netsuite-gap-minors.md, NGM4): copia de la de la raíz con el commit del
// que salió. Si una entrada nueva de la raíz cambia un caso, se actualiza esta copia y su commit.
const casos = JSON.parse(readFileSync(new URL("./host-cases.json", import.meta.url), "utf8")) as {
  source: { repo: string; stage?: string; commit: string };
  urls: Array<{ url: string; rule: "accept" | "reject"; catalog?: "accept" | "reject"; fork: "accept" | "reject"; forkNote?: string }>;
  holes: Array<{ url: string; accept: boolean; note?: string }>;
};

test("la copia de la batería anota el commit de Nouter del que salió", () => {
  assert.equal(casos.source.repo, "Nouter-ai/nouter");
  assert.match(casos.source.commit, /^[0-9a-f]{40}$/);
});

test("checkUrl sigue la batería común de E614", () => {
  for (const c of casos.urls) {
    const esperado = c.catalog ?? c.rule;
    assert.equal(checkUrl(c.url) === null ? "accept" : "reject", esperado, c.url);
  }
});

test("cada diferencia con el fork tiene su nota", () => {
  for (const c of casos.urls) {
    if (c.fork !== c.rule) assert.ok(c.forkNote && c.forkNote.length > 0, c.url);
  }
});

test("el hueco y sus ajustes siguen la batería común", () => {
  for (const h of casos.holes) {
    const holes = urlHoles(h.url);
    const settings = holes.filter((f) => /^[a-zA-Z]{1,30}$/.test(f)).map((field) => ({ field, fills: "url" }));
    assert.equal(checkEntry(con({ url: h.url, settings })).length === 0, h.accept, h.url);
  }
});
