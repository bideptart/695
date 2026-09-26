"use strict";
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.detectRequestSource = void 0;
const detectRequestSource = (req, res, next) => __awaiter(void 0, void 0, void 0, function* () {
    const origin = req.headers.origin;
    const referer = req.headers.referer;
    const host = req.headers.host;
    const requestOrigin = ['localhost', 'qa', 'ucaas'];
    for (let str of requestOrigin) {
        if (host) {
            if (host.includes(str)) {
                req.body.origin = str;
            }
        }
    }
    next();
});
exports.detectRequestSource = detectRequestSource;
