import { ConfigService } from "@nestjs/config";
import { ConversationStoreService } from "../stubs/conversation-store.service";
import { AuditEventoService } from "../stubs/audit-evento.service";
import { CrmBriefStubService } from "../stubs/crm-brief.stub";
import { QuotaStubService } from "../stubs/quota.stub";
import { CatalogAwareLlmPort } from "../stubs/catalog-aware-llm.port";
import { StubRagPipeline } from "../stubs/stub-rag-pipeline";
import { HandoffService } from "../handoff/handoff.service";
import { ReasoningTraceService } from "../reasoning/reasoning-trace.service";
import { NurtureWorkerService } from "../nurture/nurture.worker";
import { ToolsExecutorService } from "../../tools-catalog/tools-executor.service";
import { RegistroConsultaCatalogoService } from "../../tools-catalog/registro-consulta-catalogo.service";
import { CatalogToolsService } from "../../tools-catalog/catalog-tools.service";
import { ScriptService } from "../script/script.service";
import { DetectorNombresLocal } from "../script/nombre-ner.local";
import { IntentClassifierService } from "./intent-classifier.service";
import { OrchestratorService } from "./orchestrator.service";

/**
 * El nombre capturado en el flujo conversacional llega íntegro a
 * `camposCapturados`, que es lo que persiste el CRM.
 */

function flowConfig(flow: "v2" | "v3" | "v4"): ConfigService {
  const valores: Record<string, unknown> = {
    "conversation.flow": flow,
    "conversation.canaryPct": 0,
    "conversation.fieldTestReset": false,
    "conversation.nombreNer.mode": "local",
    "ai.providersMode": "fake",
    "cupo.mensualMensajes": 1000,
    "cupo.aiTokensHardLimit": undefined,
  };
  return {
    get: (clave: string) => valores[clave],
  } as unknown as ConfigService;
}

/** Detector con spans fijos: reproduce lo que el NER devuelve en producción. */
function detectorFake(spans: Record<string, Array<{ texto: string; score: number }>>) {
  return {
    detectar: async (texto: string) => ({
      entidades: spans[texto] ?? [],
      modeloDisponible: true,
    }),
  } as unknown as DetectorNombresLocal;
}

function buildOrchestrator(opts?: {
  flow?: "v2" | "v3" | "v4";
  detector?: DetectorNombresLocal | null;
}) {
  const config = flowConfig(opts?.flow ?? "v4");
  const store = new ConversationStoreService(undefined, config);
  const audit = new AuditEventoService();
  const catalogFake = {
    findSkuBajoPiso: jest.fn(async () => null),
    findSkuPisoVigente: jest.fn(async () => null),
  } as unknown as CatalogToolsService;
  const orch = new OrchestratorService(
    store,
    new ScriptService(undefined, config, opts?.detector ?? null),
    new HandoffService(store, audit),
    new IntentClassifierService(),
    new ToolsExecutorService(catalogFake),
    new RegistroConsultaCatalogoService(),
    audit,
    new CrmBriefStubService(),
    new QuotaStubService(),
    new CatalogAwareLlmPort(),
    new StubRagPipeline(),
    new ReasoningTraceService(),
    undefined,
    config,
    undefined,
    catalogFake,
    new NurtureWorkerService(config),
    opts?.detector ?? null,
  );
  return { orch, store };
}

function turn(
  orch: OrchestratorService,
  thread: string,
  id: string,
  texto: string,
  buttonPayload?: string,
) {
  return orch.handleTurn({
    canal: "whatsapp",
    externalThreadId: thread,
    externalMessageId: id,
    texto,
    buttonPayload,
    recibidoEn: new Date().toISOString(),
  });
}

describe("nombre en el flujo conversacional", () => {
  it("v4 guarda el nombre suelto tras la temporada", async () => {
    const { orch, store } = buildOrchestrator();
    await turn(orch, "nombre-v4", "m1", "Jun-Sep 2027", "fecha.jun_sep");
    const res = await turn(orch, "nombre-v4", "m2", "Patricio");

    const conv = await store.findById(res.conversacionId);
    expect(conv?.camposCapturados.nombre).toBe("Patricio");
  });

  it("v4 normaliza minúsculas y apellidos", async () => {
    const { orch, store } = buildOrchestrator();
    await turn(orch, "nombre-v4-lower", "m1", "Ene-May", "fecha.ene_may");
    const res = await turn(orch, "nombre-v4-lower", "m2", "ana ruiz");

    const conv = await store.findById(res.conversacionId);
    expect(conv?.camposCapturados.nombre).toBe("Ana Ruiz");
  });

  it("v4 toma el nombre de una pista con cortesía", async () => {
    const { orch, store } = buildOrchestrator();
    await turn(orch, "nombre-v4-pista", "m1", "Oct-Dic 2027", "fecha.oct_dic");
    const res = await turn(orch, "nombre-v4-pista", "m2", "Buenas tardes, soy Karla");

    const conv = await store.findById(res.conversacionId);
    expect(conv?.camposCapturados.nombre).toBe("Karla");
  });

  it("v2 captura nombre y fecha en el mismo mensaje", async () => {
    const { orch, store } = buildOrchestrator({ flow: "v2" });
    const res = await turn(orch, "nombre-v2", "m1", "Hola, soy Ana Ruiz y es para el 22 de diciembre de 2027");

    const conv = await store.findById(res.conversacionId);
    expect(conv?.camposCapturados.nombre).toBe("Ana Ruiz");
    expect(conv?.camposCapturados.fechaTentativa?.fecha).toBe("2027-12-22");
  });

  it("no guarda una frase de intención como nombre", async () => {
    const { orch, store } = buildOrchestrator({ flow: "v2" });
    await turn(orch, "nombre-v2-frase", "m1", "Hola");
    const res = await turn(orch, "nombre-v2-frase", "m2", "Quiero reservar");

    const conv = await store.findById(res.conversacionId);
    expect(conv?.camposCapturados.nombre).toBeFalsy();
    expect(conv?.pasoGuion).not.toBe("accion");
  });

  it("usa el modelo local para un nombre en minúsculas sin pista", async () => {
    const detector = detectorFake({
      "ximena": [{ texto: "Ximena", score: 0.98 }],
    });
    const { orch, store } = buildOrchestrator({ detector });
    await turn(orch, "nombre-v4-modelo", "m1", "Jun-Sep 2027", "fecha.jun_sep");
    const res = await turn(orch, "nombre-v4-modelo", "m2", "ximena");

    const conv = await store.findById(res.conversacionId);
    expect(conv?.camposCapturados.nombre).toBe("Ximena");
  });

  it("no toma el nombre de un familiar como contacto", async () => {
    const detector = detectorFake({
      "Es para mi hija Ximena": [{ texto: "Ximena", score: 0.99 }],
    });
    const { orch, store } = buildOrchestrator({ detector });
    await turn(orch, "nombre-v4-tercero", "m1", "Jun-Sep 2027", "fecha.jun_sep");
    const res = await turn(orch, "nombre-v4-tercero", "m2", "Es para mi hija Ximena");

    const conv = await store.findById(res.conversacionId);
    expect(conv?.camposCapturados.nombre).toBeFalsy();
  });
});
