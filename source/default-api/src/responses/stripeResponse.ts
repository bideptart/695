const STRIPE_RESPONSE = {
    EMAIL_NOT_EXISTS: "Email doesn't exist.",
    INCORRECT_PASSWORD: "Incorrect Password",
    EMAIL_NOT_UNIQUE: "Email Already Exists.",
    LOGGED_IN: "User logged in successfully.",
} as const

export default STRIPE_RESPONSE;