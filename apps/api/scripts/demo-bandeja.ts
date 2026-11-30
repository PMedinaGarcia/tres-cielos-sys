/**
 * Datos de demostración para revisar la bandeja priorizada y el popover de
 * asignación. Crea asesores de la sede y hilos que cubren cada nivel.
 *
 * Uso: DATABASE_URL=... npx ts-node --transpile-only scripts/demo-bandeja.ts
 * Es idempotente: borra los registros con el prefijo `demo-` antes de sembrar.
 */
import { PrismaClient } from "@prisma/client";
import { hashPassword } from "../src/auth/password";
import { SEDE_ID } from "@tres-cielos/shared";

const prisma = new PrismaClient();
const ORG_ID = "org-tres-cielos";
const PASSWORD = "DemoBandeja2026!";

const min = (n: number) => new Date(Date.now() + n * 60_000);

async function limpiar() {
  const clientes = await prisma.cliente.findMany({
    where: { id: { startsWith: "demo-" } },
    select: { id: true },
  });
  const ids = clientes.map((c) => c.id);
  if (ids.length === 0) return;
  await prisma.mensaje.deleteMany({
    where: { conversacion: { clienteId: { in: ids } } },
  });
  await prisma.cliente.deleteMany({ where: { id: { in: ids } } });
  await prisma.usuario.deleteMany({ where: { id: { startsWith: "demo-" } } });
}

type Hilo = {
  id: string;
  nombre: string;
  telefono: string;
  asesorId: string | null;
  estadoBot: "activo" | "escalado" | "humano";
  sla: Date | null;
  etapa: "nuevo_bot" | "calificado" | "contactado" | "propuesta" | "ganado";
  calificacion: "calificado" | "en_exploracion";
  listo: boolean;
  primerContacto: boolean;
  propuesta: boolean;
  mensajes: Array<{ autor: "prospecto" | "bot" | "asesor"; texto: string; hace: number }>;
};

const HILOS: Hilo[] = [
  {
    id: "demo-01",
    nombre: "Mariana Robles",
    telefono: "+5215511000001",
    asesorId: "demo-ana",
    estadoBot: "escalado",
    sla: min(-9),
    etapa: "calificado",
    calificacion: "calificado",
    listo: false,
    primerContacto: false,
    propuesta: false,
    mensajes: [
      { autor: "prospecto", texto: "Hola, quiero ver opciones para mi boda en mayo", hace: 60 },
      { autor: "bot", texto: "¡Hola Mariana! ¿Cuántos invitados esperas?", hace: 58 },
      { autor: "prospecto", texto: "Como 180. ¿Puedo hablar con una persona?", hace: 40 },
      { autor: "bot", texto: "Claro, un asesor te contacta en breve.", hace: 39 },
    ],
  },
  {
    id: "demo-02",
    nombre: "Carlos y Fernanda",
    telefono: "+5215511000002",
    asesorId: "demo-luis",
    estadoBot: "escalado",
    sla: min(11),
    etapa: "calificado",
    calificacion: "calificado",
    listo: false,
    primerContacto: false,
    propuesta: false,
    mensajes: [
      { autor: "prospecto", texto: "¿Tienen fecha libre el 14 de febrero?", hace: 25 },
      { autor: "bot", texto: "Déjame revisar disponibilidad.", hace: 24 },
      { autor: "prospecto", texto: "Perfecto, ¿me confirmas precio por 120 personas?", hace: 20 },
    ],
  },
  {
    id: "demo-03",
    nombre: "Alejandra Ortiz",
    telefono: "+5215511000003",
    asesorId: "demo-luis",
    estadoBot: "humano",
    sla: min(20),
    etapa: "calificado",
    calificacion: "calificado",
    listo: true,
    primerContacto: true,
    propuesta: false,
    mensajes: [
      { autor: "prospecto", texto: "Nos casamos en octubre, 150 invitados", hace: 120 },
      { autor: "bot", texto: "Te comparto el paquete 2027.", hace: 118 },
      { autor: "asesor", texto: "Hola Alejandra, ya revisé tu fecha. Te mando la propuesta hoy.", hace: 95 },
      { autor: "prospecto", texto: "Sí, por favor. También queremos ver el jardín.", hace: 12 },
    ],
  },
  {
    id: "demo-04",
    nombre: "Grupo Lumen",
    telefono: "+5215511000004",
    asesorId: null,
    estadoBot: "escalado",
    sla: min(18),
    etapa: "calificado",
    calificacion: "calificado",
    listo: false,
    primerContacto: false,
    propuesta: false,
    mensajes: [
      { autor: "prospecto", texto: "Buscamos sede para evento corporativo de 300 personas", hace: 30 },
      { autor: "bot", texto: "Un coordinador te asignará un ejecutivo.", hace: 29 },
    ],
  },
  {
    id: "demo-05",
    nombre: "Sofía Delgado",
    telefono: "+5215511000005",
    asesorId: "demo-ana",
    estadoBot: "humano",
    sla: null,
    etapa: "contactado",
    calificacion: "calificado",
    listo: false,
    primerContacto: true,
    propuesta: false,
    mensajes: [
      { autor: "prospecto", texto: "Muchas gracias por la info", hace: 200 },
      { autor: "asesor", texto: "Con gusto, cualquier duda aquí estoy.", hace: 190 },
      { autor: "prospecto", texto: "Una última cosa: ¿aceptan pago en parcialidades?", hace: 8 },
    ],
  },
  {
    id: "demo-06",
    nombre: "Ricardo Nava",
    telefono: "+5215511000006",
    asesorId: "demo-ana",
    estadoBot: "activo",
    sla: null,
    etapa: "nuevo_bot",
    calificacion: "en_exploracion",
    listo: false,
    primerContacto: false,
    propuesta: false,
    mensajes: [
      { autor: "prospecto", texto: "Hola, apenas estoy cotizando", hace: 300 },
      { autor: "bot", texto: "¿Qué tipo de evento tienes en mente?", hace: 297 },
    ],
  },
  {
    id: "demo-07",
    nombre: "Boda Torres",
    telefono: "+5215511000007",
    asesorId: "demo-luis",
    estadoBot: "humano",
    sla: null,
    etapa: "propuesta",
    calificacion: "calificado",
    listo: true,
    primerContacto: true,
    propuesta: true,
    mensajes: [
      { autor: "asesor", texto: "Te envío la propuesta firmada.", hace: 1500 },
      { autor: "prospecto", texto: "Recibida, la revisamos y te decimos.", hace: 1400 },
    ],
  },
  {
    id: "demo-08",
    nombre: "XV Años Regina",
    telefono: "+5215511000008",
    asesorId: "demo-ana",
    estadoBot: "activo",
    sla: null,
    etapa: "ganado",
    calificacion: "calificado",
    listo: false,
    primerContacto: true,
    propuesta: true,
    mensajes: [
      { autor: "asesor", texto: "¡Felicidades! Anticipo confirmado.", hace: 4000 },
      { autor: "prospecto", texto: "Gracias!!", hace: 3900 },
    ],
  },
];

async function main() {
  await limpiar();

  const passwordHash = await hashPassword(PASSWORD);
  const asesores = [
    { id: "demo-ana", nombre: "Ana Sofía Ramírez", disponible: true },
    { id: "demo-luis", nombre: "Luis Miguel Ortega", disponible: true },
    { id: "demo-pao", nombre: "Paola Fuentes", disponible: false },
  ];
  for (const a of asesores) {
    await prisma.usuario.create({
      data: {
        id: a.id,
        email: `${a.id}@trescielos.local`,
        nombre: a.nombre,
        rol: "asesor",
        passwordHash,
        organizacionId: ORG_ID,
        activo: true,
        disponible: a.disponible,
        sedes: { create: { sedeId: SEDE_ID } },
      },
    });
  }

  for (const h of HILOS) {
    const cliente = await prisma.cliente.create({
      data: {
        id: h.id,
        nombre: h.nombre,
        telefono: h.telefono,
        estadoAtencion:
          h.estadoBot === "escalado"
            ? "escalado"
            : h.estadoBot === "humano"
              ? "en_atencion"
              : "bot_activo",
        asesorAsignadoId: h.asesorId,
        canalOrigen: "whatsapp",
        sedeInteresId: SEDE_ID,
        primerContactoEn: new Date(Date.now() - 86_400_000),
        ultimoContactoEn: new Date(Date.now() - (h.mensajes.at(-1)?.hace ?? 30) * 60_000),
      },
    });
    const opp = await prisma.oportunidad.create({
      data: {
        clienteId: cliente.id,
        tipoEvento: "boda",
        etapa: h.etapa,
        calificacion: h.calificacion,
        listoParaCotizar: h.listo,
        primerContactoHumanoEn: h.primerContacto
          ? new Date(Date.now() - 3_600_000)
          : null,
        propuestaEnviadaEn: h.propuesta
          ? new Date(Date.now() - 1_500 * 60_000)
          : null,
        asesorAsignadoId: h.asesorId,
        aforo: 150,
      },
    });
    const conv = await prisma.conversacion.create({
      data: {
        clienteId: cliente.id,
        oportunidadId: opp.id,
        canal: "whatsapp",
        externalThreadId: `demo-thread-${h.id}`,
        estadoBot: h.estadoBot,
        asesorLockId: h.estadoBot === "humano" ? h.asesorId : null,
        slaVenceEn: h.sla,
        escaladoEn: h.estadoBot === "escalado" ? min(-30) : null,
        motivoHandoff: h.estadoBot === "escalado" ? "solicitud_usuario" : null,
        cola: h.estadoBot === "escalado" ? "comercial" : null,
        camposCapturados: {
          nombre: h.nombre,
          tipoEvento: "boda",
          aforo: 150,
          rangoInversion: "r350_499",
          encajeEconomico: "si",
        },
      },
    });
    for (const m of h.mensajes) {
      await prisma.mensaje.create({
        data: {
          conversacionId: conv.id,
          direccion: m.autor === "prospecto" ? "entrante" : "saliente",
          autor: m.autor,
          canal: "whatsapp",
          contenido: m.texto,
          creadoEn: new Date(Date.now() - m.hace * 60_000),
        },
      });
    }
  }

  console.log(`Demo bandeja: ${HILOS.length} hilos y ${asesores.length} asesores.`);
  console.log(`Contraseña de asesores demo: ${PASSWORD}`);
}

main()
  .then(async () => {
    await prisma.$disconnect();
  })
  .catch(async (e) => {
    console.error(e);
    await prisma.$disconnect();
    process.exit(1);
  });
