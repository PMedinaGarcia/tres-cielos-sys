import {
  esNombrePersona,
  extraerAutorreferencia,
  mensajeEsSoloNombre,
  normalizarNombre,
  proporcionNombre,
  terceroAntesDelNombre,
} from "./nombre-reglas";

describe("normalizarNombre", () => {
  it("deja el nombre en formato propio y corrige mayúsculas", () => {
    expect(normalizarNombre("ana")).toBe("Ana");
    expect(normalizarNombre("ANA")).toBe("Ana");
    expect(normalizarNombre("  ana   paola  ")).toBe("Ana Paola");
    expect(normalizarNombre("JUAN CARLOS")).toBe("Juan Carlos");
  });

  it("respeta partículas y acentos del nombre compuesto", () => {
    expect(normalizarNombre("María de los Ángeles")).toBe("María de los Ángeles");
    expect(normalizarNombre("Ana del Carmen")).toBe("Ana del Carmen");
  });

  it("quita tratamientos y cortesía", () => {
    expect(normalizarNombre("Lic. Fernanda Gómez")).toBe("Fernanda Gómez");
    expect(normalizarNombre("Ing. Ana Ruiz")).toBe("Ana Ruiz");
    expect(normalizarNombre("Don José")).toBe("José");
  });

  it("quita el ruido que precede al nombre", () => {
    expect(normalizarNombre("Es Ana")).toBe("Ana");
    expect(normalizarNombre("Buenas, Ana")).toBe("Ana");
    expect(normalizarNombre("la señora Ana")).toBe("Ana");
    expect(normalizarNombre("Aquí Ana")).toBe("Ana");
  });

  it("se queda con la primera persona cuando hay varias", () => {
    expect(normalizarNombre("Ana y Luis")).toBe("Ana");
    expect(normalizarNombre("Ana, Luis y Pedro")).toBe("Ana");
  });

  it("conserva apellidos con guion o apóstrofo", () => {
    expect(normalizarNombre("ana-ruiz")).toBe("Ana-Ruiz");
    expect(normalizarNombre("Ana O'Neil")).toBe("Ana O'Neil");
  });

  it("devuelve null cuando no queda nombre", () => {
    expect(normalizarNombre("")).toBeNull();
    expect(normalizarNombre("   ")).toBeNull();
    expect(normalizarNombre("el la los")).toBeNull();
  });
});

describe("esNombrePersona", () => {
  it("acepta nombres con forma de persona", () => {
    for (const n of [
      "Ana",
      "Ana Ruiz",
      "Paty",
      "María de los Ángeles",
      "José Luis Hernández Pérez",
    ]) {
      expect(esNombrePersona(n)).toBe(true);
    }
  });

  it("rechaza frases, intención y datos de contacto", () => {
    for (const n of [
      "Quiero reservar",
      "Tengo dudas",
      "Quiero cotizar una boda",
      "Hola Patricio",
      "Tres Cielos",
      "ana@test.com",
      "5512345678",
      "22 de diciembre",
      "Ene-May",
      "",
      null,
      undefined,
    ]) {
      expect(esNombrePersona(n)).toBe(false);
    }
  });

  it("rechaza frases largas aunque empiecen con nombre", () => {
    expect(esNombrePersona("Ana quiero cotizar una boda para 150 personas")).toBe(
      false,
    );
  });
});

describe("mensajeEsSoloNombre", () => {
  it("acepta un nombre suelto o con cortesía", () => {
    for (const t of ["Ana", "ana", "Soy Ana", "Buenas, Ana Ruiz", "Aquí Ana"]) {
      expect(mensajeEsSoloNombre(t)).toBe(true);
    }
  });

  it("rechaza mensajes con otras intenciones", () => {
    for (const t of [
      "Hola",
      "buenas tardes",
      "Quiero reservar",
      "quiero cotizar una boda para 150 personas",
      "Jun-Sep 2027",
      "Tengo dudas",
      "120 personas",
      "no",
    ]) {
      expect(mensajeEsSoloNombre(t)).toBe(false);
    }
  });
});

describe("nombreDeTercero / autorreferencia", () => {
  it("detecta que el nombre es de un familiar", () => {
    expect(terceroAntesDelNombre("Es para mi hija Ximena", "Ximena")).toBe(true);
    expect(terceroAntesDelNombre("mi esposo Luis", "Luis")).toBe(true);
  });

  it("no marca tercero cuando el prospecto se nombra primero", () => {
    expect(terceroAntesDelNombre("Ana y mi esposo Luis", "Ana")).toBe(false);
  });

  it("extrae el nombre propio de la cláusula yo", () => {
    expect(extraerAutorreferencia("Mi esposo Luis y yo Ana")).toBe("Ana");
    expect(extraerAutorreferencia("mi novio y yo Karla")).toBe("Karla");
    expect(extraerAutorreferencia("Ana")).toBeNull();
  });
});

describe("proporcionNombre", () => {
  it("mide cuánto del mensaje es el nombre", () => {
    expect(proporcionNombre("Ana", "Ana")).toBe(1);
    expect(proporcionNombre("Ana", "soy Ana")).toBeCloseTo(1 / 2);
    expect(proporcionNombre("Ana", "hola soy Ana y quiero cotizar")).toBeCloseTo(
      1 / 6,
    );
  });
});
