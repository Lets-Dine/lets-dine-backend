import { Injectable, Logger, NestMiddleware } from "@nestjs/common";
import { NextFunction, Request, Response } from "express";

@Injectable()
export class RequestLoggerMiddleware implements NestMiddleware {
  private readonly logger = new Logger("HTTP");

  use(req: Request, res: Response, next: NextFunction): void {
    if (/\/sync(\?|$)/.test(req.originalUrl)) {
      next();
      return;
    }
    const start = Date.now();

    res.on("finish", () => {
      // A diner's reservation link carries its secret token in the path; keep it out of the logs.
      const url = req.originalUrl.replace(/(\/public\/reservations\/)[^/?]+/, "$1:token");
      this.logger.log(`${req.method} ${url} ${res.statusCode} - ${Date.now() - start}ms`);
    });

    next();
  }
}
