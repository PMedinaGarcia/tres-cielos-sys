import { Module } from "@nestjs/common";
import { ScriptService } from "./script.service";
import { NombreModule } from "./nombre.module";

@Module({
  imports: [NombreModule],
  providers: [ScriptService],
  exports: [ScriptService, NombreModule],
})
export class ScriptModule {}
