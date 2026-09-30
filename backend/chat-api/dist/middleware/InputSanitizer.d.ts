import { Request, Response, NextFunction } from 'express';
/**
 * Input Sanitization Middleware
 * Sanitizes and validates input to prevent XSS, SQL injection, and other injection attacks
 */
export declare class InputSanitizer {
    /**
     * Sanitize string input to prevent XSS and injection attacks
     * This is a conservative sanitization - we rely on validation to block malicious patterns
     */
    private static sanitizeString;
    /**
     * Sanitize object recursively
     * Made public for use in Validator middleware
     */
    static sanitizeObject(obj: any): any;
    /**
     * Check for SQL injection patterns using syntax-based detection
     * Detects SQL syntax structure rather than just keywords to reduce false positives
     * This approach doesn't require business term whitelisting
     */
    private static detectSQLInjection;
    /**
     * Check for XSS patterns
     */
    private static detectXSS;
    /**
     * Check for NoSQL injection patterns (MongoDB operator injection)
     * Detects MongoDB operators that could be used for injection attacks
     */
    private static detectNoSQLInjection;
    /**
     * Sanitize object to remove MongoDB operators
     * This prevents NoSQL injection by removing dangerous operators from user input
     */
    private static sanitizeNoSQLObject;
    /**
     * Check for command injection patterns using syntax-based detection
     * Detects command execution patterns rather than just operators to reduce false positives
     * This approach automatically handles currency values and parentheses in normal text
     */
    private static detectCommandInjection;
    /**
     * Main sanitization middleware
     */
    static sanitize(): (req: Request, res: Response, next: NextFunction) => void;
    /**
     * Security validation middleware - logs and blocks malicious inputs
     */
    static validateSecurity(): (req: Request, res: Response, next: NextFunction) => Response<any, Record<string, any>>;
}
export default InputSanitizer;
