"use strict";
let users = [];

export class UserController {
    // CORE
    public static add(id: string, userId: string, domain: string) {
        if (id && userId && domain) {
            const user = { id, userId, domain };
            users.push(user);
        }
    }

    public static remId(id: string) {
        if (id) {
            users = users.filter((user) => user.id != id);
        }
    }

    public static getId(id: string) {
        if (id) {
            return users.filter((user) => user.id == id);
        }
    }
    public static getUser(userId: string, domain: string) {
        return users.filter(
            (user) => user.userId === userId && user.domain === domain,
        );
    }
    public static getToken(doc: any) {
        if (doc && doc.room && doc.domain) {
            return users.filter(
                (user) => user.domain == doc.domain && user.domain == doc.domain,
            );
        }
    }
    // CORE
}
