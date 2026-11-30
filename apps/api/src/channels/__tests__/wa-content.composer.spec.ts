import {
  REINICIAR_FLUJO_PAYLOAD,
  REINICIO_ESPERAR_PAYLOAD,
  REINICIO_GUION_PAYLOAD,
  REINICIO_PRUEBA_CUERPO,
} from "@tres-cielos/shared";
import { attachWaContent, composeWaContent } from "../wa-content.composer";
import {
  COPY_V4_B1_RETRY,
  COPY_V4_CTA_RETRY,
  COPY_V4_HANDOFF_EJECUTIVO,
  COPY_V4_HANDOFF_VISITA,
  COPY_V4_PDF,
  COPY_V4_PRESUPUESTO_FUERA_RETRY,
} from "../../conversation/script/script-v4.copy";

describe("composeWaContent", () => {
  it("nombre / fecha / aforo son texto sin hablar_asesor en la burbuja", () => {
    for (const paso of ["nombre", "fecha", "aforo"] as const) {
      const wa = composeWaContent({
        texto: "pregunta",
        ruta: "guion",
        pasoGuion: paso,
      });
      expect(wa?.kind).toBe("text");
      expect(wa?.templateId).toBe(`guion.${paso}`);
      expect(wa?.buttons).toBeUndefined();
    }
  });

  it("ocasion es list-picker sin hablar_asesor", () => {
    const wa = composeWaContent({
      texto: "¿Qué tipo de evento celebran?",
      ruta: "guion",
      pasoGuion: "ocasion",
    });
    expect(wa?.kind).toBe("list-picker");
    expect(wa?.templateId).toBe("guion.ocasion");
    const ids = wa?.list?.items.map((i) => i.id) ?? [];
    expect(ids).toEqual(
      expect.arrayContaining(["ocasion.boda", "ocasion.xv"]),
    );
    expect(ids).not.toContain("hablar_asesor");
  });

  it("sede residual es texto", () => {
    const wa = composeWaContent({
      texto: "Nuestra sede es Tres Cielos Tequesquitengo.",
      ruta: "guion",
      pasoGuion: "sede",
    });
    expect(wa?.kind).toBe("text");
    expect(wa?.templateId).toBe("guion.sede");
  });

  it("intencion con ficha PDF adjunta conserva botones Sí/No", () => {
    const wa = composeWaContent({
      texto: "Nuestra sede es Tres Cielos Tequesquitengo. ¿Desean cotizar?",
      ruta: "guion",
      pasoGuion: "intencion",
      document: {
        filename: "Tres Cielos Paquete Bodas 2027.pdf",
        mime: "application/pdf",
        url: "http://localhost:3011/public/guion/paquete-bodas-2027.pdf",
      },
    });
    expect(wa?.kind).toBe("quick-reply");
    expect(wa?.buttons?.map((b) => b.id)).toEqual([
      "intencion.si",
      "intencion.no",
    ]);
    expect(wa?.document?.filename).toMatch(/Paquete Bodas 2027/);
    expect(wa?.document?.url).toMatch(/paquete-bodas-2027\.pdf$/);
  });

  it("intencion es quick-reply Sí / No", () => {
    const wa = composeWaContent({
      texto: "¿Desean cotizar?",
      ruta: "guion",
      pasoGuion: "intencion",
    });
    expect(wa?.kind).toBe("quick-reply");
    expect(wa?.buttons?.map((b) => b.id)).toEqual([
      "intencion.si",
      "intencion.no",
    ]);
  });

  it("faq_libre / catalogo / rag / safe son texto", () => {
    const cases = [
      { ruta: "guion", pasoGuion: "faq_libre", templateId: "guion.faq_libre" },
      { ruta: "catalogo", pasoGuion: "aforo", templateId: "canal.catalogo" },
      { ruta: "rag", pasoGuion: "faq_libre", templateId: "canal.rag" },
      { ruta: "safe", pasoGuion: "nombre", templateId: "canal.safe" },
    ];
    for (const c of cases) {
      const wa = composeWaContent({
        texto: "respuesta",
        ruta: c.ruta,
        pasoGuion: c.pasoGuion,
      });
      expect(wa?.kind).toBe("text");
      expect(wa?.templateId).toBe(c.templateId);
      expect(wa?.buttons).toBeUndefined();
    }
  });

  it("cierre de nutrición es texto sin botones de cotización", () => {
    const wa = composeWaContent({
      texto: "Conservamos tu solicitud",
      ruta: "safe",
      pasoGuion: "faq_libre",
    });
    expect(wa?.kind).toBe("text");
    expect(wa?.templateId).toBe("canal.nutricion");
    expect(wa?.buttons).toBeUndefined();
  });

  it("handoff es texto sin botones", () => {
    const wa = composeWaContent({
      texto: "te conecto con un asesor",
      ruta: "handoff",
      pasoGuion: "nombre",
    });
    expect(wa?.kind).toBe("text");
    expect(wa?.templateId).toBe("canal.handoff");
    expect(wa?.buttons).toBeUndefined();
    expect(wa?.list).toBeUndefined();
  });

  it("handoff v4 de visita y ejecutivo ofrece volver al inicio", () => {
    const casos = [
      {
        texto: COPY_V4_HANDOFF_VISITA("Ana"),
        templateId: "canal.handoff_visita",
        contentVariables: { "1": "Ana" },
      },
      {
        texto: COPY_V4_HANDOFF_VISITA(null),
        templateId: "canal.handoff_visita_base",
      },
      {
        texto: COPY_V4_HANDOFF_EJECUTIVO("Ana"),
        templateId: "canal.handoff_ejecutivo",
        contentVariables: { "1": "Ana" },
      },
      {
        texto: COPY_V4_HANDOFF_EJECUTIVO(),
        templateId: "canal.handoff_ejecutivo_base",
      },
    ];
    for (const caso of casos) {
      const wa = composeWaContent({ texto: caso.texto, ruta: "handoff" });
      expect(wa?.kind).toBe("quick-reply");
      expect(wa?.templateId).toBe(caso.templateId);
      expect(wa?.contentVariables).toEqual(caso.contentVariables);
      expect(wa?.buttons).toEqual([
        { id: "flujo.reiniciar", title: "Volver al inicio" },
      ]);
      expect(wa?.buttons?.[0]?.title.length).toBeLessThanOrEqual(20);
    }
  });

  it("silencio o body vacío no produce contenido", () => {
    expect(
      composeWaContent({ texto: "", ruta: "guion", pasoGuion: "nombre" }),
    ).toBeUndefined();
    expect(
      composeWaContent({
        texto: "hola",
        ruta: "silencio",
        pasoGuion: "nombre",
      }),
    ).toBeUndefined();
  });

  it("v2 nombre_fecha sin fecha es list-picker; con fecha solo texto; aforo_inversion pide aforo en texto y rango en list-picker", () => {
    const b1 = composeWaContent({
      texto: "¿nombre y fecha?",
      ruta: "guion",
      pasoGuion: "nombre_fecha",
      fechaTentativa: null,
    });
    expect(b1?.kind).toBe("list-picker");
    expect(b1?.templateId).toBe("guion.nombre_fecha");
    expect(b1?.list?.items.map((i) => i.title)).toEqual([
      "Ene-May 2027",
      "Jun-Sep 2027",
      "Oct-Dic 2027",
      "2028",
    ]);
    const b1SoloNombre = composeWaContent({
      texto: "¿cómo te llamas?",
      ruta: "guion",
      pasoGuion: "nombre_fecha",
      fechaTentativa: {
        tipo: "rango",
        desde: "2027-06-01",
        hasta: "2027-09-30",
        flexible: true,
      },
    });
    expect(b1SoloNombre?.kind).toBe("text");
    expect(b1SoloNombre?.templateId).toBe("guion.nombre_fecha");
    const b2Aforo = composeWaContent({
      texto: "¿Para cuántas personas sería aproximadamente?",
      ruta: "guion",
      pasoGuion: "aforo_inversion",
    });
    expect(b2Aforo?.kind).toBe("text");
    expect(b2Aforo?.templateId).toBe("guion.aforo");
    const b2 = composeWaContent({
      texto: "inversión",
      ruta: "guion",
      pasoGuion: "aforo_inversion",
      aforo: 150,
    });
    expect(b2?.kind).toBe("list-picker");
    expect(b2?.list?.items.map((i) => i.id)).toEqual(
      expect.arrayContaining([
        "inversion.r250_349",
        "inversion.por_definir",
      ]),
    );
    expect(b2?.list?.items.map((i) => i.id)).not.toContain("hablar_asesor");
    const b3 = composeWaContent({
      texto: "¿Se sentirían cómodos con 250,000?",
      ruta: "guion",
      pasoGuion: "aclaracion_piso",
    });
    expect(b3?.kind).toBe("quick-reply");
    expect(b3?.buttons?.map((b) => b.id)).toEqual([
      "aclaracion.si",
      "aclaracion.no",
    ]);
    expect(b3?.buttons?.map((b) => b.title)).toEqual([
      "Sí, lo consideramos",
      "Buscamos algo menor",
    ]);
    for (const title of b3?.buttons?.map((b) => b.title) ?? []) {
      expect(title.length).toBeLessThanOrEqual(20);
    }
  });

  it("v4 fecha_ventana es list-picker con las cuatro temporadas", () => {
    const wa = composeWaContent({
      texto: "¿En qué temporada?",
      ruta: "guion",
      pasoGuion: "fecha_ventana",
    });
    expect(wa?.kind).toBe("list-picker");
    expect(wa?.templateId).toBe("guion.fecha_ventana");
    expect(wa?.list?.items.map((i) => i.title)).toEqual([
      "Ene-May 2027",
      "Jun-Sep 2027",
      "Oct-Dic 2027",
      "2028",
    ]);
  });

  it("v4 accion adjunta PDF y lista de CTAs; v2 accion sigue en texto", () => {
    const document = {
      filename: "Tres Cielos Paquete Bodas 2027.pdf",
      mime: "application/pdf" as const,
      url: "http://localhost:3011/public/guion/paquete-bodas-2027.pdf",
    };
    const v4 = composeWaContent({
      texto: "Gracias, Ana.",
      ruta: "guion",
      pasoGuion: "accion",
      document,
      accionModo: "cta_v4",
    });
    expect(v4?.kind).toBe("list-picker");
    expect(v4?.templateId).toBe("guion.accion_cta");
    expect(v4?.document?.url).toMatch(/paquete-bodas-2027\.pdf$/);
    expect(v4?.list?.items.map((i) => i.id)).toEqual([
      "accion.visita",
      "accion.ejecutivo",
      "accion.fuera_presupuesto",
    ]);
    const legacy = composeWaContent({
      texto: "x",
      ruta: "guion",
      pasoGuion: "accion",
    });
    expect(legacy?.kind).toBe("text");
    expect(legacy?.templateId).toBe("guion.accion");
  });

  it("v4 presupuesto_fuera es list-picker con tres rangos", () => {
    const wa = composeWaContent({
      texto: "¿En qué rango está su presupuesto?",
      ruta: "guion",
      pasoGuion: "presupuesto_fuera",
    });
    expect(wa?.kind).toBe("list-picker");
    expect(wa?.templateId).toBe("guion.presupuesto_fuera");
    expect(wa?.list?.items.map((i) => i.title)).toEqual([
      "200-250 mil",
      "250-300 mil",
      "Fuera de Rango",
    ]);
  });

  it("reintentos v4 usan otro templateId y la CTA primera lleva el nombre", () => {
    const temporada = composeWaContent({
      texto: COPY_V4_B1_RETRY,
      ruta: "guion",
      pasoGuion: "fecha_ventana",
    });
    expect(temporada?.templateId).toBe("guion.fecha_ventana_retry");

    const cta = composeWaContent({
      texto: COPY_V4_PDF("Ana"),
      ruta: "guion",
      pasoGuion: "accion",
      accionModo: "cta_v4",
      nombre: "Ana",
    });
    expect(cta?.templateId).toBe("guion.accion_cta");
    expect(cta?.contentVariables).toEqual({ "1": "Ana" });

    const ctaRetry = composeWaContent({
      texto: COPY_V4_CTA_RETRY,
      ruta: "guion",
      pasoGuion: "accion",
      accionModo: "cta_v4",
      nombre: "Ana",
    });
    expect(ctaRetry?.templateId).toBe("guion.accion_cta_retry");
    expect(ctaRetry?.contentVariables).toBeUndefined();

    const rango = composeWaContent({
      texto: COPY_V4_PRESUPUESTO_FUERA_RETRY,
      ruta: "guion",
      pasoGuion: "presupuesto_fuera",
    });
    expect(rango?.templateId).toBe("guion.presupuesto_fuera_retry");
  });

  it("el cierre de prueba manda la plantilla aparte y conserva el handoff", () => {
    const prev = process.env.TWILIO_CONTENT_SID_CANAL_REINICIO_PRUEBA;
    process.env.TWILIO_CONTENT_SID_CANAL_REINICIO_PRUEBA = "HXreinicio";
    try {
      const out = attachWaContent({
        textoRespuesta: COPY_V4_HANDOFF_VISITA("Ana"),
        ruta: "handoff",
        reinicioPrueba: true,
      });
      expect(out.textoRespuesta).toContain(COPY_V4_HANDOFF_VISITA("Ana"));
      expect(out.textoRespuesta).toContain(REINICIO_PRUEBA_CUERPO);
      expect(out.waContent?.templateId).toBe("canal.handoff_visita");
      expect(out.waContent?.buttons?.map((btn) => btn.id)).toEqual([
        REINICIO_GUION_PAYLOAD,
      ]);
      expect(out.waContent?.body).not.toContain(REINICIO_PRUEBA_CUERPO);
      expect(out.waFollowUp?.templateId).toBe("canal.reinicio_prueba");
      expect(out.waFollowUp?.kind).toBe("quick-reply");
      expect(out.waFollowUp?.contentSid).toBe("HXreinicio");
      expect(out.waFollowUp?.buttons?.map((btn) => btn.id)).toEqual([
        REINICIAR_FLUJO_PAYLOAD,
        REINICIO_ESPERAR_PAYLOAD,
      ]);
      expect(
        out.waFollowUp?.buttons?.every((btn) => btn.title.length <= 20),
      ).toBe(true);
    } finally {
      if (prev == null) delete process.env.TWILIO_CONTENT_SID_CANAL_REINICIO_PRUEBA;
      else process.env.TWILIO_CONTENT_SID_CANAL_REINICIO_PRUEBA = prev;
    }
  });
});
