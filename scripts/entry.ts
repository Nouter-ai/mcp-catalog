// Las reglas de una entrada del catálogo (docs/yunta/catalogo-mcp.md en Nouter-ai/nouter). yunta-control las repite
// en src/catalogo-mcp.ts: si cambian acá, cambian allá.

export interface Entry {
  id: string; registry?: string; url: string; name: string; landing?: { es: string }; color: string;
  tagline: string; description: string; settings: Setting[]; trustedLogin: string[];
}

// Lo que carga el admin del tenant: el Client ID, el Client secret siempre como secret (cifrado, nunca en este repo), o
// un valor que llena el hueco de la url (el Account ID de NetSuite, docs/yunta/netsuite.md).
export type Setting = { field: string; variable: "MCP_FIXED_CLIENT_ID" }
  | { field: string; variable: "MCP_FIXED_CLIENT_SECRET"; secret: true } | { field: string; fills: "url" };

// Los ids de los gatekeepers del OS (los nativos del Directory, los ambientales y los que todavía no entran): un MCP no puede
// tomarlos, y deben coincidir con RESERVED_IDS de yunta-control. "mcp-" es el prefijo de los MCP propios de cada empresa.
export const RESERVED = ["context", "scheduler", "mcp", "mcp-portal", "websearch", "confluence", "google", "slack", "github", "gitlab",
  "microsoft", "salesforce", "netsuite", "zoominfo", "emdash", "nouter-platform", "nouter-sor", "spotify", "x", "homeassistant", "email",
  "eset", "hexnode", "control", "delivery"] as const;

const KEYS = new Set(["id", "registry", "url", "name", "landing", "color", "tagline", "description", "settings", "trustedLogin"]);
// Regla de host de las URLs del catálogo: rechaza las IPv4/IPv6 no públicas y sus formas numéricas o comprimidas, los
// nombres internos y los puertos. La batería de casos vive en scripts/host-cases.json.
const esIPv4 = (host: string): number[] | null => {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!m) return null;
  const partes = m.slice(1).map(Number);
  return partes.every((n) => n <= 255) ? partes : null;
};

const ipv4NoPublica = ([a, b, c]: readonly number[]): boolean =>
  a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b! >= 16 && b! <= 31)
  || (a === 192 && b === 168) || (a === 100 && b! >= 64 && b! <= 127) || (a === 192 && b === 0 && (c === 0 || c === 2))
  || (a === 198 && (b === 18 || b === 19)) || a! >= 224;

function ipv6Groups(raw: string): number[] | null {
  if (!raw.includes(":") || raw.includes("%")) return null;
  const partes = raw.split("::");
  if (partes.length > 2) return null;
  const izq = partes[0] ? partes[0].split(":") : [];
  const der = partes.length === 2 && partes[1] ? partes[1].split(":") : [];
  const nums = (xs: string[]) => xs.map((g) => /^[0-9a-f]{1,4}$/i.test(g) ? parseInt(g, 16) : NaN);
  const a = nums(izq), b = nums(der);
  if (a.some(Number.isNaN) || b.some(Number.isNaN)) return null;
  if (partes.length === 1) return a.length === 8 ? a : null;
  const ceros = 8 - a.length - b.length;
  if (ceros < 1) return null;
  return [...a, ...Array<number>(ceros).fill(0), ...b];
}

function ipv6NoPublica(host: string): boolean {
  const g = ipv6Groups(host);
  if (!g) return true;
  if (g.every((x) => x === 0)) return true;
  if (g.slice(0, 7).every((x) => x === 0) && g[7] === 1) return true;
  if ((g[0]! & 0xffc0) === 0xfe80) return true;
  if ((g[0]! & 0xfe00) === 0xfc00) return true;
  if ((g[0]! & 0xff00) === 0xff00) return true;
  const ultima = () => ipv4NoPublica([g[6]! >> 8, g[6]! & 255, g[7]! >> 8, g[7]! & 255]);
  if (g.slice(0, 5).every((x) => x === 0) && g[5] === 0xffff) return ultima();
  if (g.slice(0, 6).every((x) => x === 0)) return ultima();
  if (g.slice(0, 4).every((x) => x === 0) && g[4] === 0xffff && g[5] === 0) return ultima();
  return false;
}

const nombreProhibido = (host: string): boolean =>
  host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")
  || host.endsWith(".home.arpa") || host === "metadata" || host.startsWith("metadata.") || host === "instance-data";

export function hostNoPublico(hostname: string): boolean {
  let host = hostname.toLowerCase();
  if (host.startsWith("[") && host.endsWith("]")) host = host.slice(1, -1);
  if (host.includes(":")) return ipv6NoPublica(host);
  if (host.endsWith(".")) host = host.slice(0, -1);
  if (!host || host.startsWith(".") || host.endsWith(".") || host.includes("..")) return true;
  const v4 = esIPv4(host);
  return v4 ? ipv4NoPublica(v4) : nombreProhibido(host);
}

export function checkUrl(url: string): string | null {
  let u: URL;
  try { u = new URL(url); } catch { return "url: no es una URL"; }
  if (u.protocol !== "https:") return "url: tiene que ser https";
  if (u.username || u.password) return "url: no puede llevar credenciales";
  if (u.hash) return "url: no puede llevar fragmento";
  if (u.port !== "") return "url: no puede llevar puerto";
  if (hostNoPublico(u.hostname)) return "url: el host es privado";
  return null;
}

const HOLE = /\{([^}]*)\}/g;
// Los huecos de una url, en orden: {campo} como primera etiqueta del host. checkEntry exige que haya uno como mucho.
export const urlHoles = (url: string): string[] => [...url.matchAll(HOLE)].map((m) => m[1]);
// La url con cada hueco reemplazado por una etiqueta de ejemplo, para validarla como cualquier otra.
const sample = (url: string) => url.replace(HOLE, "x");

function holeError(url: string): string | null {
  const holes = urlHoles(url);
  if (!holes.length) return null;
  if (holes.length > 1) return "url: un solo hueco {campo}";
  if (!/^[a-zA-Z]{1,30}$/.test(holes[0])) return "url: el hueco es {campo}, letras hasta 30";
  // Solo la primera etiqueta completa del host, con al menos dos etiquetas no vacías detrás, sin puerto ni punto final:
  // el valor del admin no elige el proveedor y la forma no puede colar una etiqueta vacía ni un puerto.
  if (!/^https:\/\/\{[a-zA-Z]{1,30}\}\.[^/?#{}.:]+(?:\.[^/?#{}.:]+)+(?:[/?][^{}]*)?$/.test(url)) {
    return "url: el hueco va como primera etiqueta del host (https://{campo}.dominio.com/...), sin etiquetas vacías, punto final ni puerto";
  }
  return null;
}

function isSetting(s: unknown): boolean {
  if (typeof s !== "object" || s === null) return false;
  const o = s as Record<string, unknown>;
  if (typeof o.field !== "string" || !/^[a-zA-Z]{1,30}$/.test(o.field)) return false;
  const keys = Object.keys(o).toSorted().join();
  if (o.fills !== undefined) return o.fills === "url" && keys === "field,fills";
  if (o.variable === "MCP_FIXED_CLIENT_ID") return keys === "field,variable";
  return o.variable === "MCP_FIXED_CLIENT_SECRET" && o.secret === true && keys === "field,secret,variable";
}

const text = (v: unknown, max: number) => typeof v === "string" && v.trim() === v && v.length > 0 && v.length <= max;

export function checkEntry(raw: unknown): string[] {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return ["la entrada tiene que ser un objeto"];
  const e = raw as Record<string, unknown>;
  const errors: string[] = [];
  for (const k of Object.keys(e)) if (!KEYS.has(k)) errors.push(`clave desconocida: ${k}`);
  const id = e.id;
  if (typeof id !== "string" || !/^[a-z][a-z0-9-]{0,19}$/.test(id)) errors.push("id: minúsculas, letras, números y guiones, hasta 20");
  else if ((RESERVED as readonly string[]).includes(id) || id.startsWith("mcp-")) errors.push(`id: ${id} está reservado`);
  if (e.registry !== undefined && (typeof e.registry !== "string" || !/^[a-zA-Z0-9.-]+\/[a-zA-Z0-9._-]+$/.test(e.registry))) {
    errors.push("registry: el nombre del registro oficial, como com.notion/mcp");
  }
  if (typeof e.url !== "string") errors.push("url: falta");
  else {
    const hole = holeError(e.url);
    if (hole) errors.push(hole);
    else { const err = checkUrl(sample(e.url)); if (err) errors.push(err); }
  }
  if (!text(e.name, 40)) errors.push("name: obligatorio, hasta 40");
  if (!text(e.tagline, 60)) errors.push("tagline: obligatorio, hasta 60");
  if (!text(e.description, 300)) errors.push("description: obligatoria, hasta 300");
  if (typeof e.color !== "string" || !/^#[0-9A-F]{6}$/.test(e.color)) errors.push("color: #RRGGBB en mayúsculas");
  if (e.landing !== undefined) {
    const l = e.landing as Record<string, unknown>;
    if (typeof l !== "object" || l === null || Object.keys(l).join() !== "es" || !text(l.es, 80)) errors.push("landing: { es } hasta 80");
  }
  if (!Array.isArray(e.settings)) errors.push("settings: tiene que ser una lista");
  else {
    for (const s of e.settings as Record<string, unknown>[]) if (!isSetting(s)) {
      errors.push("settings: { field, variable: \"MCP_FIXED_CLIENT_ID\" }, { field, variable: \"MCP_FIXED_CLIENT_SECRET\", secret: true } o { field, fills: \"url\" }");
    }
    // Cada hueco con su ajuste fills, y cada fills con su hueco.
    const fills = (e.settings as Record<string, unknown>[]).filter((s) => s?.fills === "url").map((s) => s.field);
    const holes = typeof e.url === "string" ? urlHoles(e.url) : [];
    if (fills.toSorted().join() !== holes.toSorted().join()) errors.push("settings: cada hueco de la url con su { field, fills: \"url\" }");
  }
  if (!Array.isArray(e.trustedLogin) || !e.trustedLogin.every((t) => typeof t === "string" && checkUrl(t) === null)) {
    errors.push("trustedLogin: issuers https exactos, como https://github.com/login/oauth");
  } else if (e.trustedLogin.length && !(Array.isArray(e.settings)
    && e.settings.some((s: Record<string, unknown>) => s?.variable === "MCP_FIXED_CLIENT_ID"))) {
    errors.push("trustedLogin: pide un cliente (el Client ID en settings)");
  }
  return errors;
}
