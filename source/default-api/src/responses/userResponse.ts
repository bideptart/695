const USER = {
    INSERT: "User created successfully.",
    UPDATE: "User updated successfully.",
    DELETE: "User deleted successfully.",
    NOT_EXISTS: "User not found.",
    PLAN_UNAVAILABLE: "Plan is not available.",
    PRICE_MISMATCH: "Price Mismatch.",
    PAYMENT_REQUIRED: "Payment is required for this transaction.",
    PAYMENT_FAILURE: "Payment failed. Please try again later.",
    METHOD_REQUIRED: "Payment method is required for this transaction.",
} as const

export default USER;