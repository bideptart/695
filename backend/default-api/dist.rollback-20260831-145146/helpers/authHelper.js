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
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.generatePassword = exports.validatePassword = exports.generateToken = void 0;
const jsonwebtoken_1 = __importDefault(require("jsonwebtoken"));
const dotenv_1 = __importDefault(require("dotenv"));
const bcryptjs_1 = __importDefault(require("bcryptjs"));
dotenv_1.default.config();
// Function to generate a JWT token
const generateToken = (payload, rememberMe = false) => {
    // const secret = process.env.JWT_SECRET as string;
    // const validity = rememberMe ? '720hr' : process.env.JWT_VALIDITY as string;
    const secret = process.env.JWT_SECRET;
    const validity = rememberMe ? "72hr" : process.env.JWT_VALIDITY;
    // Ensure the JWT_SECRET is defined
    if (!secret) {
        throw new Error("JWT secret is not defined in environment variables");
    }
    // Sign and generate the token
    const token = jsonwebtoken_1.default.sign(payload, secret, {
        expiresIn: validity, // Set expiration time as needed
    });
    return token;
};
exports.generateToken = generateToken;
const validatePassword = (inputPassword, storedHashedPassword) => __awaiter(void 0, void 0, void 0, function* () {
    return yield bcryptjs_1.default.compare(inputPassword, storedHashedPassword);
});
exports.validatePassword = validatePassword;
const generatePassword = (length = 12, options = { hasUpperCase: true, hasNumbers: true, hasSymbols: true }) => {
    const lowerCase = "abcdefghijklmnopqrstuvwxyz";
    const upperCase = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
    const numbers = "0123456789";
    const symbols = "!@#$%^&*()_+[]{}|;:',.<>?";
    let allCharacters = lowerCase;
    if (options.hasUpperCase)
        allCharacters += upperCase;
    if (options.hasNumbers)
        allCharacters += numbers;
    if (options.hasSymbols)
        allCharacters += symbols;
    if (allCharacters.length === 0) {
        throw new Error("At least one character set must be enabled.");
    }
    let password = "";
    for (let i = 0; i < length; i++) {
        const randomIndex = Math.floor(Math.random() * allCharacters.length);
        password += allCharacters[randomIndex];
    }
    return password;
};
exports.generatePassword = generatePassword;
