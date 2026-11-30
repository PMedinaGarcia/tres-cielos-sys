import {
  Controller,
  Get,
  Query,
  UseGuards,
  UsePipes,
  ValidationPipe,
} from "@nestjs/common";
import { JwtAuthGuard } from "../../auth/guards/jwt-auth.guard";
import { RolesGuard } from "../../auth/guards/roles.guard";
import { Roles } from "../../auth/decorators/roles.decorator";
import { CurrentUser } from "../../auth/decorators/current-user.decorator";
import type { PanelUser } from "../../auth/auth.types";
import { SeguimientoService } from "./seguimiento.service";
import { ListSeguimientoQueryDto } from "./dto/seguimiento.dto";

@Controller("seguimiento")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles("asesor", "coordinador", "admin")
@UsePipes(new ValidationPipe({ whitelist: true, transform: true }))
export class SeguimientoController {
  constructor(private readonly seguimiento: SeguimientoService) {}

  @Get()
  list(
    @CurrentUser() actor: PanelUser,
    @Query() query: ListSeguimientoQueryDto,
  ) {
    return this.seguimiento.listar(actor, query);
  }
}
