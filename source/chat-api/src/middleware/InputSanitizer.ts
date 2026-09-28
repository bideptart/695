import { Request, Response, NextFunction } from 'express';
import SecurityLogger from '@/utils/SecurityLogger';

/**
 * Input Sanitization Middleware
 * Sanitizes and validates input to prevent XSS, SQL injection, and other injection attacks
 */
export class InputSanitizer {
    /**
     * Sanitize string input to prevent XSS and injection attacks
     * This is a conservative sanitization - we rely on validation to block malicious patterns
     */
    private static sanitizeString(input: any): string {
        if (typeof input !== 'string') {
            return input;
        }

        // Remove null bytes (always dangerous)
        let sanitized = input.replace(/\0/g, '');
        
        // Remove script tags (XSS prevention)
        sanitized = sanitized.replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '');
        
        // Remove dangerous HTML tags that could execute scripts
        sanitized = sanitized.replace(/<iframe\b[^<]*(?:(?!<\/iframe>)<[^<]*)*<\/iframe>/gi, '');
        sanitized = sanitized.replace(/<object\b[^<]*(?:(?!<\/object>)<[^<]*)*<\/object>/gi, '');
        sanitized = sanitized.replace(/<embed\b[^<]*(?:(?!<\/embed>)<[^<]*)*<\/embed>/gi, '');
        
        // Remove javascript: protocol
        sanitized = sanitized.replace(/javascript:/gi, '');
        
        // Remove event handlers (onclick, onerror, etc.)
        sanitized = sanitized.replace(/\s*on\w+\s*=\s*["'][^"']*["']/gi, '');
        sanitized = sanitized.replace(/\s*on\w+\s*=\s*[^\s>]*/gi, '');
        
        // Note: We don't aggressively remove SQL characters here because:
        // 1. Parameterized queries protect against SQL injection
        // 2. Some legitimate input may contain these characters
        // 3. The validateSecurity method will detect and block SQL injection patterns
        
        return sanitized.trim();
    }

    /**
     * Sanitize object recursively
     * Made public for use in Validator middleware
     */
    public static sanitizeObject(obj: any): any {
        if (obj === null || obj === undefined) {
            return obj;
        }

        if (typeof obj === 'string') {
            return this.sanitizeString(obj);
        }

        if (Array.isArray(obj)) {
            return obj.map(item => this.sanitizeObject(item));
        }

        if (typeof obj === 'object') {
            // First sanitize MongoDB operators
            const nosqlSanitized = this.sanitizeNoSQLObject(obj);
            
            // Then sanitize string values recursively
            const sanitized: any = {};
            for (const key in nosqlSanitized) {
                if (nosqlSanitized.hasOwnProperty(key)) {
                    sanitized[key] = this.sanitizeObject(nosqlSanitized[key]);
                }
            }
            return sanitized;
        }

        return obj;
    }

    /**
     * Check for SQL injection patterns using syntax-based detection
     * Detects SQL syntax structure rather than just keywords to reduce false positives
     * This approach doesn't require business term whitelisting
     */
    private static detectSQLInjection(input: string): boolean {
        // SQL injection patterns based on SQL syntax structure, not just keywords
        // This approach is more dynamic and doesn't need business term whitelists
        
        // High-confidence patterns: SQL syntax structure (always suspicious)
        const sqlSyntaxPatterns = [
            // SQL comment markers (but allow # in normal contexts like "Order #12345")
            // Only flag # when it's clearly SQL injection (with quotes or SQL keywords)
            /(['"])\s*(--|\/\*|#)/,
            /(--|\/\*|\*\/)\s*['"]/,
            /(\/\*|\*\/|--)/,
            // # followed by SQL keywords or quotes (SQL injection)
            /#\s*['"]/,
            /['"]\s*#/,
            // Quotes with SQL operators (classic SQL injection pattern)
            /(['"])\s*(;|--|\/\*)/,
            // SQL statements with semicolons (stacked queries)
            /;\s*(SELECT|INSERT|UPDATE|DELETE|DROP|CREATE|ALTER|EXEC|EXECUTE)/i,
            // UNION SELECT (SQL query combination)
            /(\bUNION\b.*\bSELECT\b)/i,
            // OR/AND with quotes and equals (SQL boolean injection: ' OR '1'='1)
            /['"]\s*(\bOR\b|\bAND\b)\s+['"]\d+['"]\s*=\s*['"]\d+['"]/i,
            /['"]\s*(\bOR\b|\bAND\b)\s+['"][^'"]+['"]\s*=\s*['"][^'"]+['"]/i,
            // Quote followed by OR/AND (SQL injection attempt)
            /\d*['"]\s*(\bOR\b|\bAND\b)/i,
            // Pattern: ' OR '1'='1 or ' AND '1'='1
            /['"]\s*(\bOR\b|\bAND\b)\s+['"]/i,
            /['"]\s*(\bOR\b|\bAND\b)\s+['"]\d+['"]\s*=\s*['"]\d+['"]/i,
            // Parentheses with OR/AND (SQL injection: ') OR ('1'='1)
            /\)\s*(\bOR\b|\bAND\b)\s*\(/i,
            /\)\s*(\bOR\b|\bAND\b)\s*\(['"]\d+['"]\s*=\s*['"]\d+['"]/i,
            // OR/AND with numeric comparisons (SQL injection: OR 1=1)
            /(\bOR\b|\bAND\b)\s+\d+\s*=\s*\d+/i,
            /(\bOR\b|\bAND\b)\s+['"]\s*=\s*['"]/i,
            // SQL keywords followed by SQL syntax (SELECT ... FROM, INSERT INTO, etc.)
            /\bSELECT\b.*\bFROM\b/i,
            /\bINSERT\s+INTO\b/i,
            /\bUPDATE\b.*\bSET\b/i,
            /\bDELETE\s+FROM\b/i,
            /\bDROP\s+(TABLE|DATABASE|SCHEMA)\b/i,
            /\bCREATE\s+(TABLE|DATABASE|SCHEMA)\b/i,
            /\bALTER\s+TABLE\b/i,
            // SQL keywords with quotes (suspicious when combined with SQL syntax)
            /['"]\s*(\bSELECT\b|\bINSERT\b|\bUPDATE\b|\bDELETE\b|\bDROP\b|\bCREATE\b|\bALTER\b|\bEXEC\b|\bEXECUTE\b|\bUNION\b)/i,
            /(\bSELECT\b|\bINSERT\b|\bUPDATE\b|\bDELETE\b|\bDROP\b|\bCREATE\b|\bALTER\b|\bEXEC\b|\bEXECUTE\b|\bUNION\b)\s*['"]/i,
            // EXEC/EXECUTE with quotes (stored procedure injection)
            /['"]\s*(\bEXEC\b|\bEXECUTE\b)/i,
            /(\bEXEC\b|\bEXECUTE\b)\s*['"]/i,
        ];

        // Check for SQL syntax patterns
        // This approach doesn't need business term whitelisting because:
        // 1. Business names like "Insurance Select, Inc." don't have SQL syntax
        // 2. SQL injection has specific syntax patterns (quotes, operators, SQL keywords in sequence)
        // 3. We detect SQL statement structure, not just isolated keywords
        return sqlSyntaxPatterns.some(pattern => pattern.test(input));
    }

    /**
     * Check for XSS patterns
     */
    private static detectXSS(input: string): boolean {
        const xssPatterns = [
            // Script tags (any variation)
            /<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi,
            /<script/gi,
            // Iframe tags
            /<iframe\b[^<]*(?:(?!<\/iframe>)<[^<]*)*<\/iframe>/gi,
            /<iframe/gi,
            // Event handlers (onclick, onerror, onload, etc.)
            /\s*on\w+\s*=\s*["'][^"']*["']/gi,
            /\s*on\w+\s*=\s*[^\s>]*/gi,
            // JavaScript protocol
            /javascript:/gi,
            // Dangerous HTML tags with event handlers
            /<img[^>]+(onerror|onload)/gi,
            /<img[^>]+src[^>]*=.*javascript:/gi,
            /<svg[^>]*onload/gi,
            /<body[^>]*onload/gi,
            /<input[^>]*onfocus/gi,
            /<textarea[^>]*onfocus/gi,
            /<select[^>]*onfocus/gi,
            /<keygen[^>]*onfocus/gi,
            /<video[^>]*>.*<source[^>]*onerror/gi,
            /<audio[^>]*onerror/gi,
            // Dangerous HTML tags
            /<iframe/gi,
            /<object/gi,
            /<embed/gi,
        ];

        return xssPatterns.some(pattern => pattern.test(input));
    }

    /**
     * Check for NoSQL injection patterns (MongoDB operator injection)
     * Detects MongoDB operators that could be used for injection attacks
     */
    private static detectNoSQLInjection(input: any): boolean {
        // Check if input is an object (which could contain MongoDB operators)
        if (typeof input === 'object' && input !== null && !Array.isArray(input)) {
            // Check for MongoDB operator keys
            const mongoOperators = [
                '$ne', '$gt', '$lt', '$gte', '$lte', '$in', '$nin', '$regex', 
                '$where', '$exists', '$not', '$or', '$and', '$nor', '$elemMatch',
                '$size', '$type', '$mod', '$text', '$geoWithin', '$geoIntersects',
                '$near', '$nearSphere', '$all', '$slice', '$bitsAllSet', '$bitsAnySet',
                '$bitsAllClear', '$bitsAnyClear', '$comment', '$explain', '$hint',
                '$maxTimeMS', '$orderby', '$query', '$returnKey', '$showDiskLoc',
                '$natural', '$meta', '$isolated', '$atomic', '$snapshot'
            ];
            
            // Check if any MongoDB operator is used as a key
            const keys = Object.keys(input);
            for (const key of keys) {
                if (mongoOperators.includes(key)) {
                    return true;
                }
                // Recursively check nested objects
                if (typeof input[key] === 'object' && input[key] !== null) {
                    if (this.detectNoSQLInjection(input[key])) {
                        return true;
                    }
                }
            }
        }
        
        // Check string input for MongoDB operator patterns
        if (typeof input === 'string') {
            const nosqlPatterns = [
                // MongoDB operators in string format
                /\$ne\s*[:=]|\$gt\s*[:=]|\$lt\s*[:=]|\$gte\s*[:=]|\$lte\s*[:=]/,
                /\$in\s*[:=]|\$nin\s*[:=]|\$regex\s*[:=]|\$where\s*[:=]/,
                /\$exists\s*[:=]|\$not\s*[:=]|\$or\s*[:=]|\$and\s*[:=]/,
                // JavaScript in $where clauses
                /\$where.*function|\$where.*eval|\$where.*this/,
                // Object notation with operators
                /\{\s*"\$ne"|\{\s*"\$gt"|\{\s*"\$lt"|\{\s*"\$regex"/,
                /\{\s*"\$where"|\{\s*"\$exists"|\{\s*"\$or"|\{\s*"\$and"/,
            ];
            
            return nosqlPatterns.some(pattern => pattern.test(input));
        }
        
        // Check arrays for nested objects with operators
        if (Array.isArray(input)) {
            return input.some(item => this.detectNoSQLInjection(item));
        }
        
        return false;
    }

    /**
     * Sanitize object to remove MongoDB operators
     * This prevents NoSQL injection by removing dangerous operators from user input
     */
    private static sanitizeNoSQLObject(obj: any): any {
        if (obj === null || obj === undefined) {
            return obj;
        }

        if (Array.isArray(obj)) {
            return obj.map(item => this.sanitizeNoSQLObject(item));
        }

        if (typeof obj === 'object') {
            const sanitized: any = {};
            const mongoOperators = [
                '$ne', '$gt', '$lt', '$gte', '$lte', '$in', '$nin', '$regex', 
                '$where', '$exists', '$not', '$or', '$and', '$nor', '$elemMatch'
            ];
            
            for (const key in obj) {
                if (obj.hasOwnProperty(key)) {
                    // Skip MongoDB operators
                    if (mongoOperators.includes(key)) {
                        continue; // Remove the operator
                    }
                    // Recursively sanitize nested objects
                    sanitized[key] = this.sanitizeNoSQLObject(obj[key]);
                }
            }
            return sanitized;
        }

        return obj;
    }

    /**
     * Check for command injection patterns using syntax-based detection
     * Detects command execution patterns rather than just operators to reduce false positives
     * This approach automatically handles currency values and parentheses in normal text
     */
    private static detectCommandInjection(input: string): boolean {
        // Currency pattern: matches valid currency formats
        const currencyPattern = /^\$?\d{1,3}(,\d{3})*(\.\d{2})?$|^\$?\d+\.?\d*$/;
        
        // Check for pure currency values (e.g., $0.00, $123.45)
        if (currencyPattern.test(input.trim())) {
            return false;
        }

        // Check if input contains currency values in text (e.g., "Stripe processing fees : $0.33")
        // Extract all currency-like patterns and verify they're valid currency
        const currencyInTextPattern = /\$\d{1,3}(,\d{3})*(\.\d{2})?|\$\d+\.?\d*/g;
        const currencyMatches = input.match(currencyInTextPattern);
        if (currencyMatches) {
            // If all currency matches are valid currency values, allow the input
            // But still check for actual command injection patterns
            const allValidCurrency = currencyMatches.every(match => 
                currencyPattern.test(match.trim())
            );
            if (allValidCurrency) {
                // Currency is valid, but check for command injection patterns
                // Only flag actual command execution attempts, not just $ or () characters
                const commandExecutionPatterns = [
                    // Command substitution - $(command) - this is the real threat
                    /\$\([^)]+\)/,
                    // Backtick command substitution - `command`
                    /`[^`]+`/,
                    // Semicolon followed by commands
                    /;\s*\b(cat|ls|pwd|whoami|id|uname|wget|curl|nc|netcat|bash|sh|cmd|powershell|rm|mv|cp|chmod|chown|sudo|su)\b/i,
                    // Pipeline operators with commands
                    /\|\s*\b(cat|ls|pwd|whoami|id|uname|wget|curl|nc|netcat|bash|sh|cmd|powershell|rm|mv|cp|chmod|chown|sudo|su)\b/i,
                    // Ampersand followed by commands
                    /&\s*\b(cat|ls|pwd|whoami|id|uname|wget|curl|nc|netcat|bash|sh|cmd|powershell|rm|mv|cp|chmod|chown|sudo|su)\b/i,
                    // $ followed by command keywords (not currency)
                    /\$\s*\b(cat|ls|pwd|whoami|id|uname|wget|curl|nc|netcat|bash|sh|cmd|powershell|rm|mv|cp|chmod|chown|sudo|su)\b/i,
                    // Command keywords with dangerous operators
                    /\b(cat|ls|pwd|whoami|id|uname|wget|curl|nc|netcat|bash|sh|cmd|powershell|rm|mv|cp|chmod|chown|sudo|su)\b.*[;&|`]/i,
                ];
                return commandExecutionPatterns.some(pattern => pattern.test(input));
            }
        }

        // Check for business context (company names, etc.) - be more lenient with & and |
        const businessTerms = /\b(Inc\.|LLC|Corp|Ltd|Co\.|Solutions|Services|Systems|Select|Union|Create|Update|Dynamic|Company|Group|Partners)\b/i;
        const hasBusinessContext = businessTerms.test(input);

        // High-confidence command injection patterns (always suspicious)
        // These indicate actual command execution attempts
        const highConfidencePatterns = [
            // Command substitution - $(command) - this is the real threat
            /\$\([^)]+\)/,
            // Backtick command substitution - `command`
            /`[^`]+`/,
            // Semicolon followed by commands
            /;\s*\b(cat|ls|pwd|whoami|id|uname|wget|curl|nc|netcat|bash|sh|cmd|powershell|rm|mv|cp|chmod|chown|sudo|su)\b/i,
            // Command keywords with dangerous operators (semicolon, backtick)
            /\b(cat|ls|pwd|whoami|id|uname|wget|curl|nc|netcat|bash|sh|cmd|powershell|rm|mv|cp|chmod|chown|sudo|su)\b.*[;`]/i,
        ];

        if (highConfidencePatterns.some(pattern => pattern.test(input))) {
            return true;
        }

        // Medium-confidence patterns (operators that might be legitimate)
        if (hasBusinessContext) {
            // In business context, only flag if operators are clearly used for command chaining
            // Allow standalone & and | in business names like "Smith & Co" or "A | B Solutions"
            const suspiciousInBusiness = [
                // Command keywords with operators
                /\b(cat|ls|pwd|whoami|id|uname|wget|curl|nc|netcat|bash|sh|cmd|powershell|rm|mv|cp|chmod|chown|sudo|su)\b.*[;&|]/i,
                // Pipeline or ampersand followed by commands
                /\|\s*\b(cat|ls|pwd|whoami|id|uname|wget|curl|nc|netcat|bash|sh|cmd|powershell|rm|mv|cp|chmod|chown|sudo|su)\b/i,
                /&\s*\b(cat|ls|pwd|whoami|id|uname|wget|curl|nc|netcat|bash|sh|cmd|powershell|rm|mv|cp|chmod|chown|sudo|su)\b/i,
            ];
            return suspiciousInBusiness.some(pattern => pattern.test(input));
        }

        // Command injection patterns based on command execution syntax
        // Only flag patterns that indicate actual command execution, not just operators
        // Note: Parentheses (), braces {}, and brackets [] are NOT flagged - they're common in normal text
        // Only $(command) style command substitution is flagged (handled above)
        // Currency values are automatically detected and allowed (handled above)
        const commandInjectionPatterns = [
            // Command substitution - $(command) or `command` (already checked above, but include for completeness)
            /\$\([^)]+\)/,
            /`[^`]+`/,
            // Command operators followed by command keywords (semicolon, pipe, ampersand with commands)
            /[;&|]\s*\b(cat|ls|pwd|whoami|id|uname|wget|curl|nc|netcat|bash|sh|cmd|powershell|rm|mv|cp|chmod|chown|sudo|su)\b/i,
            // Command keywords followed by command operators
            /\b(cat|ls|pwd|whoami|id|uname|wget|curl|nc|netcat|bash|sh|cmd|powershell|rm|mv|cp|chmod|chown|sudo|su)\b.*[;&|`]/i,
            // $ followed by command keywords (not currency - already checked above)
            /\$\s*\b(cat|ls|pwd|whoami|id|uname|wget|curl|nc|netcat|bash|sh|cmd|powershell|rm|mv|cp|chmod|chown|sudo|su)\b/i,
        ];

        // Only flag if patterns indicate actual command execution
        // Don't flag standalone operators - they might be legitimate (e.g., "Smith & Co", "A | B")
        // Parentheses (), braces {}, and brackets [] are automatically allowed in normal text
        return commandInjectionPatterns.some(pattern => pattern.test(input));
    }

    /**
     * Main sanitization middleware
     */
    public static sanitize() {
        return (req: Request, res: Response, next: NextFunction) => {
            try {
                // Sanitize body
                if (req.body && typeof req.body === 'object') {
                    req.body = this.sanitizeObject(req.body);
                }

                // Sanitize query parameters
                if (req.query && typeof req.query === 'object') {
                    req.query = this.sanitizeObject(req.query);
                }

                // Sanitize params
                if (req.params && typeof req.params === 'object') {
                    req.params = this.sanitizeObject(req.params);
                }

                next();
            } catch (error: any) {
                SecurityLogger.error('Input sanitization error', { 
                    error: error?.message || String(error),
                    stack: error?.stack 
                });
                res.status(400).json({ 
                    error: { 
                        message: 'Invalid input detected' 
                    } 
                });
            }
        };
    }

    /**
     * Security validation middleware - logs and blocks malicious inputs
     */
    public static validateSecurity() {
        return (req: Request, res: Response, next: NextFunction) => {
            const checkInput = (input: any, source: string): boolean => {
                // Check for NoSQL injection in objects (MongoDB operator injection)
                const hasNoSQLInjection = this.detectNoSQLInjection(input);
                
                if (hasNoSQLInjection) {
                    SecurityLogger.warn(`Security threat detected: NoSQL Injection`, {
                        source,
                        input: typeof input === 'string' ? input.substring(0, 100) : JSON.stringify(input).substring(0, 100),
                        ip: req.ip,
                        userAgent: req.get('user-agent') || 'Unknown',
                        url: req.originalUrl,
                        method: req.method,
                        timestamp: new Date().toISOString()
                    });
                    return false;
                }
                
                if (typeof input === 'string') {
                    const hasSQLInjection = this.detectSQLInjection(input);
                    const hasXSS = this.detectXSS(input);
                    const hasCommandInjection = this.detectCommandInjection(input);

                    if (hasSQLInjection || hasXSS || hasCommandInjection) {
                        let attackType: string;
                        if (hasSQLInjection) {
                            attackType = 'SQL Injection';
                        } else if (hasXSS) {
                            attackType = 'XSS';
                        } else {
                            attackType = 'Command Injection';
                        }
                        
                        SecurityLogger.warn(`Security threat detected: ${attackType}`, {
                            source,
                            input: input.substring(0, 100), // Log first 100 chars
                            ip: req.ip,
                            userAgent: req.get('user-agent') || 'Unknown',
                            url: req.originalUrl,
                            method: req.method,
                            timestamp: new Date().toISOString()
                        });

                        return false;
                    }
                } else if (typeof input === 'object' && input !== null) {
                    if (Array.isArray(input)) {
                        return input.every(item => checkInput(item, source));
                    } else {
                        return Object.values(input).every(value => checkInput(value, source));
                    }
                }
                return true;
            };

            // Check all input sources
            const bodyValid = checkInput(req.body, 'body');
            const queryValid = checkInput(req.query, 'query');
            
            // For params, also check the original URL path for URL-encoded attacks
            let paramsValid = checkInput(req.params, 'params');
            if (paramsValid && req.originalUrl) {
                // Decode and check the original URL path
                try {
                    const decodedUrl = decodeURIComponent(req.originalUrl);
                    paramsValid = !this.detectSQLInjection(decodedUrl) && 
                                 !this.detectXSS(decodedUrl) && 
                                 !this.detectCommandInjection(decodedUrl) &&
                                 !this.detectNoSQLInjection(decodedUrl);
                } catch (e: any) {
                    // If decoding fails, it might be malicious - log and block
                    SecurityLogger.warn('URL decoding failed - possible malicious input', {
                        url: req.originalUrl,
                        error: e?.message || String(e),
                        ip: req.ip
                    });
                    paramsValid = false;
                }
            }

            if (!bodyValid || !queryValid || !paramsValid) {
                SecurityLogger.warn('Blocked malicious input request', {
                    ip: req.ip,
                    userAgent: req.get('user-agent') || 'Unknown',
                    url: req.originalUrl,
                    method: req.method,
                    timestamp: new Date().toISOString()
                });

                return res.status(400).json({ 
                    error: { 
                        message: 'Invalid or potentially malicious input detected' 
                    } 
                });
            }

            next();
        };
    }
}

export default InputSanitizer;

