"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
class ThrowException extends Error {
    constructor(message, name = "DatabaseError") {
        super(message);
        this.name = name;
    }
}
exports.default = ThrowException;
