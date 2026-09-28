export default class ThrowException extends Error {
    constructor(message: string, name: string = "DatabaseError") {
        super(message);
        this.name = name;
    }
}