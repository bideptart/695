import jwt from "jsonwebtoken";
import dotenv from "dotenv";
import bcrypt from "bcryptjs";

dotenv.config();

// Function to generate a JWT token
export const generateToken = (
    payload: object,
    rememberMe: boolean = false,
): string => {
    // const secret = process.env.JWT_SECRET as string;
    // const validity = rememberMe ? '720hr' : process.env.JWT_VALIDITY as string;
    const secret = process.env.JWT_SECRET as any;
    const validity = rememberMe ? "72hr" : (process.env.JWT_VALIDITY as any);

    // Ensure the JWT_SECRET is defined
    if (!secret) {
        throw new Error("JWT secret is not defined in environment variables");
    }

    // Sign and generate the token
    const token = jwt.sign(payload, secret, {
        expiresIn: validity, // Set expiration time as needed
    });

    return token;
};

/* The token the sign-up answers with (12 Sep 2026). It only has to last
   until the customer has chosen a number, so it lives two hours instead of
   the 30-day session, and it carries a purpose claim so the set-up routes
   (SignupTokenAuth) can tell it from a session token and refuse the latter.
   The ordinary `auth` middleware never accepts it: there is no device
   session behind it. */
export const SIGNUP_TOKEN_PURPOSE = "signup";
export const SIGNUP_TOKEN_VALIDITY = "2h";

export const generateSignupToken = (uuid: string): string => {
    const secret = process.env.JWT_SECRET as any;
    if (!secret) {
        throw new Error("JWT secret is not defined in environment variables");
    }
    return jwt.sign({ uuid, purpose: SIGNUP_TOKEN_PURPOSE }, secret, {
        expiresIn: SIGNUP_TOKEN_VALIDITY,
    });
};

export const validatePassword = async (
    inputPassword: string,
    storedHashedPassword: string,
): Promise<boolean> => {
    return await bcrypt.compare(inputPassword, storedHashedPassword);
};

export const generatePassword = (
    length: number = 12,
    options: {
        hasUpperCase?: boolean;
        hasNumbers?: boolean;
        hasSymbols?: boolean;
    } = { hasUpperCase: true, hasNumbers: true, hasSymbols: true },
): string => {
    const lowerCase = "abcdefghijklmnopqrstuvwxyz";
    const upperCase = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
    const numbers = "0123456789";
    const symbols = "!@#$%^&*()_+[]{}|;:',.<>?";

    let allCharacters = lowerCase;
    if (options.hasUpperCase) allCharacters += upperCase;
    if (options.hasNumbers) allCharacters += numbers;
    if (options.hasSymbols) allCharacters += symbols;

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
