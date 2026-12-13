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
import { SupervisionService } from "./supervision.service";
import { ListSupervisionQueryDto } from "./dto/supervision.dto";

@Controller("supervision")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles("coordinador", "admin")
@UsePipes(new ValidationPipe({ whitelist: true, transform: true }))
export class SupervisionController {
  constructor(private readonly supervision: SupervisionService) {}

  @Get()
  list(
    @CurrentUser() actor: PanelUser,
    @Query() query: ListSupervisionQueryDto,
  ) {
    return this.supervision.listar(actor, query);
  }
}
