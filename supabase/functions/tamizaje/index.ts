// supabase/functions/tamizaje/index.ts
// Equilibra TESH — Edge Function "tamizaje" v2.8
//
// Payload que envía la app:
//   { folio?, paciente: { iniciales, edad, sexo, semestre?, fecha? }, GAD7[7], PHQ9[9], user_id? }
//
// Flujo: 1 POST → guarda paciente → scoring determinístico en BD (fn_calcular_riesgo)
//        → cierre con Gemini (solo verde/amarillo) → failover de llaves y modelos → plantilla.
//
// Cambios v2.8:
//  - Modelo: gemini-3.5-flash-lite (2.5-flash-lite ya no está disponible → 404).
//  - Si un modelo da 404, prueba el siguiente (gemini-flash-lite-latest).
//  - thinkingLevel "low" (serie 3.x); si el modelo lo rechaza (400) reintenta sin thinking.

import { createClient } from "npm:@supabase/supabase-js@2";

declare const Deno: {
  env: {
    get(key: string): string | undefined;
  };
  serve(handler: (req: Request) => Response | Promise<Response>): void;
};

// ── CONFIG ─────────────────────────────────────────────────────────
const VERSION = "v2.8";
const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const GEMINI_KEYS = [Deno.env.get("GEMINI_API_KEY"), Deno.env.get("GEMINI_API_KEY_2")].filter(
  (k): k is string => Boolean(k && k.trim()),
);

// Se prueban en orden; si uno da 404 pasa al siguiente.
const GEMINI_MODELS = ["gemini-3.5-flash-lite", "gemini-flash-lite-latest"];
const GEMINI_TIMEOUT_MS = 8000; // por intento
const GEMINI_BUDGET_MS = 14000; // total

console.log(
  `tamizaje ${VERSION} iniciada | modelos=${GEMINI_MODELS.join(",")} | llaves=${GEMINI_KEYS.length} | ` +
    `gemini_1=${GEMINI_KEYS[0] ? "OK" : "NO"} gemini_2=${GEMINI_KEYS[1] ? "OK" : "NO"}`,
);

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const JSON_HEADERS = { ...CORS, "Content-Type": "application/json" };

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });
}

// ── PROMPT RESTRINGIDO: la IA SOLO redacta, nunca calcula ──────────
const PROMPT_REDACTOR = `ERES ELI, asistente de comunicación del Área de Psicología del TESH.
Recibirás el NIVEL de riesgo (verde/amarillo/rojo) de un tamizaje YA CALCULADO por el sistema.
Tu ÚNICA función es redactar el mensaje de cierre para el estudiante (3 a 5 líneas, tono cálido y profesional).
REGLAS ESTRICTAS:
- NO recalcules, NO interpretes clínicamente, NO diagnostiques, NO cambies el nivel.
- NO des consejos médicos ni terapéuticos.
- NO incluyas nombres, folios ni datos personales.
- Si el nivel es rojo, menciona OBLIGATORIAMENTE: Línea de la Vida 800 911 2000 / SAPTEL 800 472 7835 o urgencias.
- Si el nivel es amarillo, invita a agendar cita (Orientación o Terapia Psicológica).
- Si el nivel es verde, refuerza autocuidado y menciona la opción de Consejería.
- Devuelve SOLO el texto del mensaje. Sin JSON, sin encabezados.`;

// ── PLANTILLAS (respaldo: el servicio NUNCA deja de responder) ─────
const PLANTILLAS: Record<string, string> = {
  rojo: "Tu seguridad es lo más importante. Te recomendamos contactar ahora a Línea de la Vida 800 911 2000 o SAPTEL 800 472 7835, o acudir a urgencias. Requieres atención prioritaria: agenda tu cita HOY en 'Agenda de Citas' y elige Terapia Psicológica. Un profesional revisará tus respuestas.",
  amarillo:
    "Tus resultados sugieren que sería beneficioso recibir apoyo profesional. Te recomendamos agendar una cita en 'Agenda de Citas', eligiendo Orientación o Terapia Psicológica. Un profesional revisará tus respuestas.",
  verde:
    "Tus resultados no muestran señales de alerta en este momento. Mantén tus rutinas de autocuidado y, si en algún momento lo deseas, puedes agendar una sesión de Consejería. Un profesional revisará tus respuestas.",
};

// ── UTILIDADES ─────────────────────────────────────────────────────
function validarItems(p: unknown, n: number): number[] {
  if (!Array.isArray(p) || p.length !== n) {
    throw new Error(`Se esperaban ${n} respuestas`);
  }
  return p.map((v) => {
    const x = Number(v);
    if (!Number.isInteger(x) || x < 0 || x > 3) {
      throw new Error("Cada respuesta debe ser un entero entre 0 y 3");
    }
    return x;
  });
}

function folioAleatorio(): string {
  return "EQ-" + String(Math.floor(Math.random() * 9000) + 1000);
}

function normalizarFolio(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const f = v.trim().toUpperCase();
  return /^EQ-[A-Z0-9-]{2,24}$/.test(f) ? f : null;
}

// ── GEMINI con failover de llaves y modelos ────────────────────────
type IntentoGemini = { texto: string | null; error: string | null };

interface GeminiCandidatePart {
  text?: unknown;
}

interface GeminiResponseShape {
  candidates?: Array<{
    finishReason?: string;
    content?: {
      parts?: GeminiCandidatePart[];
    };
  }>;
  promptFeedback?: {
    blockReason?: string;
  };
}

async function llamarGemini(
  key: string,
  modelo: string,
  userMsg: string,
  conThinking: boolean,
  timeoutMs: number,
): Promise<IntentoGemini> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);

  const generationConfig: Record<string, unknown> = {
    temperature: 0.4,
    maxOutputTokens: 600,
  };
  // Serie 3.x: thinkingLevel "low" = respuesta rápida.
  if (conThinking) {
    generationConfig.thinkingConfig = { thinkingLevel: "low" };
  }

  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelo)}:generateContent?key=${encodeURIComponent(key)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: ctrl.signal,
        body: JSON.stringify({
          system_instruction: { parts: [{ text: PROMPT_REDACTOR }] },
          contents: [{ role: "user", parts: [{ text: userMsg }] }],
          generationConfig,
        }),
      },
    );

    const raw = await res.text();
    if (!res.ok) {
      return { texto: null, error: `HTTP ${res.status}: ${raw.slice(0, 300)}` };
    }

    let d: GeminiResponseShape;
    try {
      d = JSON.parse(raw) as GeminiResponseShape;
    } catch {
      return { texto: null, error: `JSON inválido: ${raw.slice(0, 200)}` };
    }

    const candidato = d?.candidates?.[0];
    const partes = candidato?.content?.parts ?? [];
    const texto = partes
      .map((p) => (typeof p?.text === "string" ? p.text : ""))
      .join("")
      .trim();

    if (!texto) {
      const motivo = candidato?.finishReason ?? d?.promptFeedback?.blockReason ?? "sin contenido";
      return { texto: null, error: `Sin texto (motivo=${motivo})` };
    }
    return { texto, error: null };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    const esTimeout = msg.includes("abort") || e instanceof DOMException;
    return { texto: null, error: esTimeout ? `Timeout ${Math.round(timeoutMs / 1000)}s` : msg };
  } finally {
    clearTimeout(timer);
  }
}

async function redactarCierre(
  nivel: string,
  phqTotal: number,
  gadTotal: number,
  item9: number,
): Promise<{ texto: string | null; fuente: string }> {
  if (GEMINI_KEYS.length === 0) {
    console.error("Gemini: no hay GEMINI_API_KEY ni GEMINI_API_KEY_2 configuradas");
    return { texto: null, fuente: "plantilla" };
  }

  const userMsg = `Nivel: ${nivel}. PHQ-9 total: ${phqTotal} (ítem 9: ${item9}). GAD-7 total: ${gadTotal}. Redacta el cierre.`;

  const inicio = Date.now();

  for (let i = 0; i < GEMINI_KEYS.length; i++) {
    const etiqueta = i === 0 ? "gemini_1" : "gemini_2";

    for (const modelo of GEMINI_MODELS) {
      let ultimoError: string | null = null;

      // 1er intento con thinkingLevel low; si el modelo lo rechaza (400), reintenta sin esa config.
      for (const conThinking of [true, false]) {
        const transcurrido = Date.now() - inicio;
        const restante = GEMINI_BUDGET_MS - transcurrido;
        if (restante < 2000) {
          console.error(`Gemini -> presupuesto agotado (${Math.round(transcurrido / 1000)}s)`);
          return { texto: null, fuente: "plantilla" };
        }

        const timeout = Math.min(GEMINI_TIMEOUT_MS, restante);
        const r = await llamarGemini(GEMINI_KEYS[i], modelo, userMsg, conThinking, timeout);

        if (r.texto && r.texto.length > 20) {
          console.log(
            `${etiqueta} -> OK (${modelo}, ${r.texto.length} chars, thinking=${conThinking}, ${Date.now() - inicio}ms)`,
          );
          return { texto: r.texto, fuente: etiqueta };
        }

        ultimoError = r.error;
        console.error(`${etiqueta} -> fallo (${modelo}, thinking=${conThinking}): ${r.error}`);

        // Solo un 400 justifica reintentar sin thinking.
        if (!(r.error?.startsWith("HTTP 400") ?? false)) break;
      }

      // 404 = el modelo no existe/está retirado → probar el siguiente modelo.
      // Cualquier otro error → pasar a la siguiente llave.
      if (!(ultimoError?.startsWith("HTTP 404") ?? false)) break;
    }
  }

  return { texto: null, fuente: "plantilla" };
}

// ── PACIENTE: folio del cliente o fallback ────────────────────────
type Pac = { id: string; folio: string };

async function resolverPaciente(
  supabase: ReturnType<typeof createClient>,
  folioCliente: string | null,
  p: Record<string, unknown>,
  userId: string | null,
): Promise<Pac | null> {
  const edadRaw = p.edad;
  const edadNum =
    edadRaw === null || edadRaw === undefined || edadRaw === "" ? null : Number(edadRaw);

  const datos = {
    iniciales: String(p.iniciales ?? "").slice(0, 5) || null,
    edad: edadNum !== null && Number.isFinite(edadNum) ? edadNum : null,
    sexo: String(p.sexo ?? "") || null,
    semestre: String(p.semestre ?? "") || null,
    consentimiento: true,
    user_id: userId,
  };

  if (folioCliente) {
    // ¿Ya existe? (reintento del mismo estudiante) → se reutiliza sin duplicar.
    const { data: prev, error: errPrev } = await supabase
      .from("pacientes")
      .select("id, folio, user_id")
      .eq("folio", folioCliente)
      .maybeSingle();

    if (errPrev) console.error("Buscar folio del cliente:", errPrev.message);

    if (prev && (!prev.user_id || (userId && prev.user_id === userId))) {
      console.log("Folio del cliente reutilizado:", prev.folio);
      return { id: prev.id, folio: prev.folio };
    }

    if (!prev) {
      const { data, error } = await supabase
        .from("pacientes")
        .insert({ folio: folioCliente, ...datos })
        .select("id, folio")
        .single();
      if (error) console.error("Insert con folio del cliente:", error.message);
      else return { id: data.id, folio: data.folio };
    } else {
      console.error("El folio del cliente pertenece a otro usuario; se genera uno nuevo.");
    }
  }

  // Fallback: el cliente no envió folio (o chocó con otro usuario).
  for (let i = 0; i < 5; i++) {
    const folio = folioAleatorio();
    const { data, error } = await supabase
      .from("pacientes")
      .insert({ folio, ...datos })
      .select("id, folio")
      .single();
    if (!error) return { id: data.id, folio: data.folio };
    console.error("Folio intento", i, error.message);
  }

  return null;
}

interface RiesgoRow {
  total: number;
  interpretacion: string;
  nivel: "verde" | "amarillo" | "rojo";
  alerta: boolean;
}

// ── HANDLER ────────────────────────────────────────────────────────
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });

  if (req.method !== "POST") {
    return json({ status: "error", error: "Método no permitido" }, 405);
  }

  try {
    if (!SUPABASE_URL || !SERVICE_ROLE) {
      return json(
        { status: "error", error: "Faltan variables de entorno de Supabase en Edge Function" },
        500,
      );
    }

    let body: Record<string, unknown>;
    try {
      const parsed = await req.json();
      if (!parsed || typeof parsed !== "object") {
        return json({ status: "error", error: "JSON inválido" }, 400);
      }
      body = parsed as Record<string, unknown>;
    } catch {
      return json({ status: "error", error: "JSON inválido" }, 400);
    }

    // 1) Validación estricta: la IA nunca participa aquí.
    let gad: number[];
    let phq: number[];
    try {
      gad = validarItems(body.GAD7, 7);
      phq = validarItems(body.PHQ9, 9);
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Payload inválido";
      console.error("Validación:", msg, "| keys:", Object.keys(body ?? {}).join(","));
      return json({ status: "error", error: msg }, 400);
    }

    const p =
      body.paciente && typeof body.paciente === "object"
        ? (body.paciente as Record<string, unknown>)
        : {};
    const supabase = createClient(SUPABASE_URL, SERVICE_ROLE);

    // Usuario real desde el token JWT de sesión (evitar llamada extra si es sb_publishable_*; fallback: body.user_id)
    const authHeader = req.headers.get("Authorization") ?? "";
    const token = authHeader.replace(/^Bearer\s+/i, "").trim();
    let userId: string | null = null;
    if (token && token.split(".").length === 3) {
      try {
        const { data: u } = await supabase.auth.getUser(token);
        userId = u?.user?.id ?? null;
      } catch {
        userId = null;
      }
    }
    if (!userId && typeof body.user_id === "string" && /^[0-9a-f-]{36}$/i.test(body.user_id)) {
      userId = body.user_id;
    }
    console.log("user_id vinculado:", userId ?? "ninguno (anónimo)");

    // 2) Folio: el del cliente (chat = localStorage = BD) o fallback aleatorio.
    const folioCliente = normalizarFolio(body.folio) ?? normalizarFolio(p.folio);
    const pac = await resolverPaciente(supabase, folioCliente, p, userId);
    if (!pac) throw new Error("No se pudo registrar al paciente");
    console.log("paciente:", pac.folio, "| folio recibido:", folioCliente ?? "(ninguno)");

    // 3) Scoring determinístico EN LA BD (fuente de verdad) + guardado + alertas
    async function guardar(instrumento: "GAD7" | "PHQ9", items: number[]): Promise<RiesgoRow> {
      const { data: calc, error: errCalc } = await supabase.rpc("fn_calcular_riesgo", {
        p_instrumento: instrumento,
        p_items: items,
      });
      if (errCalc) throw new Error(`Scoring ${instrumento}: ${errCalc.message}`);

      const c = (Array.isArray(calc) ? (calc[0] ?? {}) : (calc ?? {})) as Partial<RiesgoRow>;
      const resolvedRow: RiesgoRow = {
        total: Number(c.total ?? 0),
        interpretacion: String(c.interpretacion ?? ""),
        nivel: (c.nivel ?? "verde") as RiesgoRow["nivel"],
        alerta: Boolean(c.alerta),
      };

      const { data: fila, error: errIns } = await supabase
        .from("respuestas_tamizaje")
        .insert({
          paciente_id: pac!.id,
          folio: pac!.folio,
          instrumento,
          items,
          total: resolvedRow.total,
          item9: instrumento === "PHQ9" ? items[8] : null,
          interpretacion: resolvedRow.interpretacion,
          nivel: resolvedRow.nivel,
          alerta: resolvedRow.alerta,
        })
        .select("id")
        .single();
      if (errIns) throw new Error(`Guardado ${instrumento}: ${errIns.message}`);

      if (resolvedRow.alerta && fila) {
        const tipo =
          instrumento === "PHQ9" ? (items[8] > 0 ? "item9_positivo" : "phq9_grave") : "gad7_grave";
        await supabase.from("alertas").insert({
          respuesta_id: fila.id,
          paciente_id: pac!.id,
          tipo,
          mensaje: `Nivel rojo en ${instrumento} (total ${resolvedRow.total}). Se mostró contención al usuario.`,
        });
      }

      // amarillo = prioridad media → también alerta
      if (!resolvedRow.alerta && resolvedRow.nivel === "amarillo" && fila) {
        await supabase.from("alertas").insert({
          respuesta_id: fila.id,
          paciente_id: pac!.id,
          tipo: "seguimiento_amarillo",
          mensaje: `Nivel amarillo en ${instrumento} (total ${resolvedRow.total}). Prioridad media según validación clínica (09-oct / WhatsApp).`,
        });
      }

      return resolvedRow;
    }

    // GAD7 y PHQ9 EN SECUENCIA (en paralelo choca bloques_auditoria_pkey)
    const rGAD = await guardar("GAD7", gad);
    const rPHQ = await guardar("PHQ9", phq);

    const rango: Record<string, number> = { verde: 0, amarillo: 1, rojo: 2 };
    const nivel = (rango[rPHQ.nivel] ?? 0) >= (rango[rGAD.nivel] ?? 0) ? rPHQ.nivel : rGAD.nivel;

    // RD-07 — amarillo/rojo bloquea hasta liberación del psicólogo
    if (nivel !== "verde") {
      const { error: errBloq } = await supabase
        .from("pacientes")
        .update({ bloqueado: true })
        .eq("id", pac.id);
      if (errBloq) console.error("Bloqueo:", errBloq.message);
    }

    // 4) Mensaje final: rojo SIEMPRE plantilla; verde/amarillo Gemini (failover) → plantilla
    const cierre =
      nivel === "rojo"
        ? { texto: null, fuente: "plantilla" }
        : await redactarCierre(nivel, rPHQ.total, rGAD.total, phq[8]);

    const mensaje = cierre.texto ?? PLANTILLAS[nivel] ?? PLANTILLAS.verde;
    console.log(`Mensaje final vía: ${cierre.fuente}`);

    return json({
      status: "completado",
      data: {
        folio: pac.folio,
        nivel,
        bloqueado: nivel !== "verde",
        alerta: nivel === "rojo",
        resultados: [
          {
            instrumento: "GAD7",
            total: rGAD.total,
            interpretacion: rGAD.interpretacion,
            nivel: rGAD.nivel,
          },
          {
            instrumento: "PHQ9",
            total: rPHQ.total,
            interpretacion: rPHQ.interpretacion,
            item9: phq[8],
            nivel: rPHQ.nivel,
          },
        ],
      },
      mensaje,
      fuente_mensaje: cierre.fuente,
    });
  } catch (e) {
    console.error("Error en Edge Function:", e);
    return json({ status: "error", error: e instanceof Error ? e.message : "Error interno" }, 500);
  }
});
