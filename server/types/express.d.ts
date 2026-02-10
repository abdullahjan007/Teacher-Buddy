import { User as UserSchema } from "@shared/schema";

declare module "express-session" {
    interface SessionData {
        userId?: string;
    }
}

declare global {
    namespace Express {
        interface User extends UserSchema { }
    }
}

export { };
