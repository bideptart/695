export function getString(
    value: string | string[] | undefined,
    fallback = ''
): string {
    if (Array.isArray(value)) return value[0];
    return value ?? fallback;
}

export function getParams<T extends Record<string, any>>(
    params: T
): Record<keyof T, string> {
    const result: any = {};
    for (const key in params) {
        const value = params[key];
        result[key] = Array.isArray(value) ? value[0] : value;
    }
    return result;
}

