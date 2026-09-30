import { PipelineStage } from "mongoose";
export declare class ChatAggregation {
    static queryOnCollection(query: object): Promise<PipelineStage.Match>;
    static lookupForMessages(): Promise<PipelineStage.Lookup>;
    static addCountForThreadMsgs(): Promise<PipelineStage.AddFields>;
    static projectResp(): Promise<PipelineStage.Project>;
    static facetOnList(page: number, limit: number): Promise<PipelineStage.Facet>;
    static projectList(): Promise<PipelineStage.Project>;
}
