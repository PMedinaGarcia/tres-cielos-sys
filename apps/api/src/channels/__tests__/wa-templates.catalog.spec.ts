import {
  HABLAR_ASESOR_PAYLOAD,
  HABLAR_ASESOR_TEXTO,
  CONTINUAR_FLUJO_TITLE,
  REINICIAR_FLUJO_PAYLOAD,
  REINICIAR_FLUJO_TEXTO,
  REINICIO_ESPERAR_PAYLOAD,
  REINICIO_ESPERAR_TEXTO,
  REINICIO_ESPERAR_TITLE,
  WA_BUTTON_TITLE_MAX,
  WA_LIST_ITEM_TITLE_MAX,
} from "@tres-cielos/shared";
import {
  ACCION_CTA_ITEMS,
  FECHA_VENTANA_ITEMS,
  resolveInteractiveInbound,
  WA_PAYLOAD_TEXTO,
} from "../wa-templates.catalog";

describe("resolveInteractiveInbound", () => {
  it("mapea payloads de guion a texto canónico", () => {
    expect(
      resolveInteractiveInbound({
        texto: "Boda",
        buttonPayload: "ocasion.boda",
      }),
    ).toEqual({ texto: "boda", buttonPayload: "ocasion.boda" });
    expect(WA_PAYLOAD_TEXTO["sede.jardin_1"]).toBe(
      "Tres Cielos Tequesquitengo",
    );
    expect(WA_PAYLOAD_TEXTO["intencion.si"]).toBe("sí");
    expect(WA_PAYLOAD_TEXTO["aclaracion.no"]).toBe("Buscamos algo menor");
  });

  it("hablar_asesor usa el texto que matchea el regex humano", () => {
    const r = resolveInteractiveInbound({
      texto: "Hablar con asesor",
      buttonPayload: HABLAR_ASESOR_PAYLOAD,
    });
    expect(r.texto).toBe(HABLAR_ASESOR_TEXTO);
    expect(r.buttonPayload).toBe(HABLAR_ASESOR_PAYLOAD);
  });

  it("todos los items v4 tienen texto canónico y títulos dentro del límite WA", () => {
    for (const item of [...FECHA_VENTANA_ITEMS, ...ACCION_CTA_ITEMS]) {
      expect(WA_PAYLOAD_TEXTO[item.id]).toBeTruthy();
      expect(item.title.length).toBeLessThanOrEqual(WA_LIST_ITEM_TITLE_MAX);
    }
    expect(
      ACCION_CTA_ITEMS.find((item) => item.id === "accion.fuera_presupuesto")
        ?.description,
    ).toBe("Ver mas opciones");
  });

  it("reiniciar_flujo usa la palabra clave REINICIAR", () => {
    expect(CONTINUAR_FLUJO_TITLE.length).toBeLessThanOrEqual(WA_BUTTON_TITLE_MAX);
    expect(REINICIO_ESPERAR_TITLE.length).toBeLessThanOrEqual(WA_BUTTON_TITLE_MAX);
    const r = resolveInteractiveInbound({
      texto: CONTINUAR_FLUJO_TITLE,
      buttonPayload: REINICIAR_FLUJO_PAYLOAD,
    });
    expect(r.texto).toBe(REINICIAR_FLUJO_TEXTO);
    expect(r.buttonPayload).toBe(REINICIAR_FLUJO_PAYLOAD);
    const espera = resolveInteractiveInbound({
      texto: REINICIO_ESPERAR_TITLE,
      buttonPayload: REINICIO_ESPERAR_PAYLOAD,
    });
    expect(espera.texto).toBe(REINICIO_ESPERAR_TEXTO);
    expect(espera.buttonPayload).toBe(REINICIO_ESPERAR_PAYLOAD);
  });

  it("sin payload deja el texto intacto", () => {
    expect(resolveInteractiveInbound({ texto: "Patricio Medina" })).toEqual({
      texto: "Patricio Medina",
    });
  });
});
