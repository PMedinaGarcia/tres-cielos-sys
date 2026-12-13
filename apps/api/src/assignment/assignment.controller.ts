import {
  Body,
  Controller,
  Delete,
  Get,
  Post,
  Query,
  UseGuards,
  UsePipes,
  ValidationPipe,
} from "@nestjs/common";
import { CurrentUser } from "../auth/decorators/current-user.decorator";
import { Roles } from "../auth/decorators/roles.decorator";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard";
import { RolesGuard } from "../auth/guards/roles.guard";
import type { PanelUser } from "../auth/auth.types";
import { AssignmentEngine } from "./assignment-engine.service";
import { AsignarLeadDto, CandidatosQueryDto, SoltarLeadDto } from "./dto/asignacion.dto";

@Controller()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles("coordinador", "admin")
@UsePipes(new ValidationPipe({ whitelist: true, transform: true }))
export class AssignmentController {
  constructor(private readonly engine: AssignmentEngine) {}

  @Get("asignacion/carga")
  async carga(@CurrentUser() actor: PanelUser) {
    return { data: await this.engine.carga(actor) };
  }

  @Get("asignacion/cola")
  async cola(@CurrentUser() actor: PanelUser) {
    const filas = await this.engine.listarCola(actor);
    return {
      data: filas.map((fila) => ({
        id: fila.id,
        oportunidadId: fila.oportunidadId,
        clienteId: fila.oportunidad.clienteId,
        nombre: fila.oportunidad.cliente.nombre,
        calificacion: fila.oportunidad.calificacion,
        tipoEvento: fila.oportunidad.tipoEvento,
        sedeId: fila.sedeId,
        disparador: fila.disparador,
        motivo: fila.motivo,
        detalle: fila.detalle,
        creadoEn: fila.creadoEn.toISOString(),
      })),
    };
  }

  @Post("asignaciones/aviso")
  @Roles("coordinador", "admin")
  async reenviar(
    @CurrentUser() actor: PanelUser,
    @Body() body: { oportunidadId?: string },
  ) {
    const res = await this.engine.reenviarAviso(actor, body.oportunidadId ?? "");
    return { data: res };
  }

  /** Picker de asignación: carga real por asesor y recomendación del motor. */
  @Get("asignacion/candidatos")
  async candidatos(
    @CurrentUser() actor: PanelUser,
    @Query() query: CandidatosQueryDto,
  ) {
    return {
      data: await this.engine.candidatos(actor, {
        clienteId: query.clienteId,
        oportunidadId: query.oportunidadId,
      }),
    };
  }

  @Post("asignaciones")
  async reasignar(@CurrentUser() actor: PanelUser, @Body() body: AsignarLeadDto) {
    const { resultado, clienteId, oportunidadId, asesorNombre } =
      await this.engine.reasignar(actor, body);
    return {
      data: {
        clienteId,
        oportunidadId,
        asesorId: resultado.asesorId,
        asesorNombre,
        regla: "manual" as const,
        estado: resultado.estado === "conservado" ? "sin_cambios" : "asignado",
      },
    };
  }

  @Delete("asignaciones")
  async soltar(@CurrentUser() actor: PanelUser, @Body() body: SoltarLeadDto) {
    return { data: await this.engine.soltar(actor, body) };
  }
}
