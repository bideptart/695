import { ContactController } from "@/controllers/ContactController";
import { ContactRepository } from "@/repositories/ContactRepository";
// let contact = new ContactController();

export const sleep = (ms: number): Promise<void> => {
    return new Promise((resolve) => setTimeout(resolve, ms));
};
export const subjectHandlerMap = async (subject: string) => {
    const handlerMap = {
    };

    return handlerMap[subject];
};
