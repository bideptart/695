import { Optional } from "sequelize";

export interface ITier {
    id: number;
    queue: string;
    agent: string;
    state: string;
    level: number;
    position: number;

}

// Define the optional attributes for creating records
export interface ITierCreationAttributes extends Partial<ITier> { }