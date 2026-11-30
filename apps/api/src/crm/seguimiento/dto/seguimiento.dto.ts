import { Transform } from "class-transformer";
import { IsBoolean, IsIn, IsOptional, IsString, Matches } from "class-validator";
import {
  BANDA_PRESUPUESTO,
  type BandaPresupuesto,
} from "@tres-cielos/shared";

const MES_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

export class ListSeguimientoQueryDto {
  @IsOptional()
  @Matches(MES_RE, { message: "MES_INVALIDO" })
  mesDesde?: string;

  @IsOptional()
  @Matches(MES_RE, { message: "MES_INVALIDO" })
  mesHasta?: string;

  @IsOptional()
  @IsIn(BANDA_PRESUPUESTO)
  presupuesto?: BandaPresupuesto;

  @IsOptional()
  @Transform(({ value }) => value === true || value === "true" || value === "1")
  @IsBoolean()
  soloListosBot?: boolean;

  @IsOptional()
  @Transform(({ value }) => value === true || value === "true" || value === "1")
  @IsBoolean()
  soloConRespuesta?: boolean;

  /** Solo coordinador/admin: filtra por dueño comercial. */
  @IsOptional()
  @IsString()
  asesorId?: string;
}
