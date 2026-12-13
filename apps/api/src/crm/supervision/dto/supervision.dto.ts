import { Transform } from "class-transformer";
import { IsIn, IsOptional, IsString } from "class-validator";
import {
  ETAPA_COTIZACION,
  MOTIVO_CALIENTE,
  RANGO_ESPERA_HUMANA,
  SEGMENTO_SUPERVISION,
  VENTANA_WHATSAPP_FILTRO,
  type MotivoCaliente,
  type RangoEsperaHumana,
  type SegmentoSupervision,
  type VentanaWhatsAppFiltro,
} from "@tres-cielos/shared";

export class ListSupervisionQueryDto {
  @IsOptional()
  @IsIn(SEGMENTO_SUPERVISION)
  segmento?: SegmentoSupervision;

  @IsOptional()
  @IsString()
  asesorId?: string;

  @IsOptional()
  @IsIn(MOTIVO_CALIENTE)
  motivo?: MotivoCaliente;

  @IsOptional()
  @IsIn(ETAPA_COTIZACION)
  etapa?: string;

  @IsOptional()
  @IsIn(RANGO_ESPERA_HUMANA)
  espera?: RangoEsperaHumana;

  @IsOptional()
  @IsIn(VENTANA_WHATSAPP_FILTRO)
  ventana?: VentanaWhatsAppFiltro;

  @IsOptional()
  @Transform(({ value }) => (typeof value === "string" ? value.trim() : value))
  @IsString()
  q?: string;
}
