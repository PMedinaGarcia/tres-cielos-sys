import { bandaPresupuesto, presupuestoSeguimiento } from "./presupuesto";

describe("bandaPresupuesto", () => {
  it("mapea cada rango de inversión a su banda", () => {
    expect(bandaPresupuesto({ rangoInversion: "r500_mas" })).toBe("r500_mas");
    expect(bandaPresupuesto({ rangoInversion: "r350_499" })).toBe("r350_499");
    expect(bandaPresupuesto({ rangoInversion: "r250_349" })).toBe("r250_349");
    expect(bandaPresupuesto({ rangoInversion: "por_definir" })).toBe(
      "por_definir",
    );
  });

  it("menor_250 es fuera de piso, no una banda sin dato", () => {
    expect(bandaPresupuesto({ rangoInversion: "menor_250" })).toBe("fuera_piso");
  });

  it("mapea los rangos declarados tras el CTA de fuera de presupuesto", () => {
    expect(bandaPresupuesto({ rangoPresupuestoFuera: "r250_300" })).toBe(
      "r250_349",
    );
    expect(bandaPresupuesto({ rangoPresupuestoFuera: "r200_250" })).toBe(
      "r200_250",
    );
    expect(bandaPresupuesto({ rangoPresupuestoFuera: "fuera_rango" })).toBe(
      "fuera_piso",
    );
  });

  it("el rango fuera de piso manda sobre el de inversión", () => {
    expect(
      bandaPresupuesto({
        rangoInversion: "r500_mas",
        rangoPresupuestoFuera: "r200_250",
      }),
    ).toBe("r200_250");
  });

  it("sin datos y con valores desconocidos cae en sin_dato", () => {
    expect(bandaPresupuesto({})).toBe("sin_dato");
    expect(bandaPresupuesto(null)).toBe("sin_dato");
    expect(bandaPresupuesto({ rangoInversion: "inventado" })).toBe("sin_dato");
  });
});

describe("presupuestoSeguimiento", () => {
  it("ordena de mayor a menor capacidad y deja sin dato al final", () => {
    const orden = (campos: Parameters<typeof presupuestoSeguimiento>[0]) =>
      presupuestoSeguimiento(campos).orden;
    expect(orden({ rangoInversion: "r500_mas" })).toBeGreaterThan(
      orden({ rangoInversion: "r350_499" }),
    );
    expect(orden({ rangoInversion: "r350_499" })).toBeGreaterThan(
      orden({ rangoInversion: "r250_349" }),
    );
    expect(orden({ rangoInversion: "r250_349" })).toBeGreaterThan(
      orden({ rangoPresupuestoFuera: "r200_250" }),
    );
    expect(orden({ rangoPresupuestoFuera: "r200_250" })).toBeGreaterThan(
      orden({ rangoInversion: "por_definir" }),
    );
    expect(orden({ rangoInversion: "por_definir" })).toBeGreaterThan(
      orden({}),
    );
  });

  it("usa la etiqueta del bot y conserva los rangos crudos", () => {
    const r = presupuestoSeguimiento({ rangoInversion: "r350_499" });
    expect(r.etiqueta).toBe("350–499 mil");
    expect(r.rangoInversion).toBe("r350_499");
    expect(r.rangoPresupuestoFuera).toBeNull();
  });

  it("sin dato no inventa etiqueta", () => {
    const r = presupuestoSeguimiento(null);
    expect(r.banda).toBe("sin_dato");
    expect(r.etiqueta).toBeNull();
  });

  it("un rango fuera de piso se lee con su etiqueta propia", () => {
    const r = presupuestoSeguimiento({ rangoPresupuestoFuera: "r200_250" });
    expect(r.etiqueta).toBe("200–250 mil");
  });
});
