import getSequelizeInstance from "@/config/database";
import { HttpException } from "@/exceptions/HttpException";
import { literal, Op, QueryTypes } from "sequelize";
import AiAgent, { initAiAgentModel } from "@/models/AiReceptionistModel";
import { initAiKnowledgeBaseModel } from "@/models/AiKnowledgeBaseModel";
import { initAiKnowledgeChunkModel } from "@/models/AiKnowledgeChunkModel";
import {
  AiAgentDeleteRequest,
  AiAgentAnalyticsRequest,
  AiAgentListRequest,
  AiAgentRequest,
  AiAgentStatusRequest,
  AiChatAgentRequest,
  UpdateAiAgentRequest,
  UpdateAiChatAgentRequest,
  UpdateDIDToAiAgentRequest,
} from "@/interfaces/requests/AiAgentRequest";
import { AiChatAgent, initAiChatAgentModel } from "@/models/AiChatAgentModel";
import { initAiAgentIntegrationModel } from "@/models/AiAgentIntegrationModel";
import { initCallsHistoryModel } from "@/models/CallHistoryModel";

type AgentAnalyticsRow = {
  agent_uuid: string;
  agent_name: string | null;
  call_date: string | null;
  call_hour: number | string | null;
  total_calls: number | string;
  inbound_calls: number | string;
  total_duration: number | string;
  duration_count: number | string;
};

type AgentAnalyticsResponse = {
  calls_handled: number;
  average_call_duration: number;
  daily_inbound_call_distribution: Array<{
    date: string;
    calls_handled: number;
    hourly_breakdown: Array<{
      hour: number;
      calls_handled: number;
    }>;
  }>;
  hour_of_day_distribution: Array<{
    hour: number;
    calls_handled: number;
  }>;
  per_receptionist_breakdown: Array<{
    agent_uuid: string;
    agent_name: string | null;
    total_calls: number;
  }>;
};

type KnowledgeChunkRequest = {
  uuid?: string;
  content: string;
  metadata?: Record<string, unknown> | null;
  token_count?: number | null;
  embedding_status?: "pending" | "indexed" | "failed";
  vector_key?: string | null;
};

type KnowledgeBaseCreateRequest = {
  uuid?: string;
  name: string;
  source_type: "text" | "url" | "pdf" | "website";
  source_url?: string | null;
  file_name?: string | null;
  raw_text?: string | null;
  metadata?: Record<string, unknown> | null;
  status?: "processing" | "ready" | "failed";
  chunks?: KnowledgeChunkRequest[];
};

type KnowledgeBaseUpdateRequest = {
  uuid?: string;
  ingestionId?: string;
  knowledge_base_uuid?: string;
  raw_text?: string | null;
  metadata?: Record<string, unknown> | null;
  status?: "processing" | "ready" | "failed";
  chunks?: KnowledgeChunkRequest[];
};

type KnowledgeBaseListRequest = {
  page?: number;
  limit?: number;
  search?: string;
  source_type?: string;
};

type KnowledgeChunkListRequest = {
  knowledge_base_uuids?: string[];
};

type KnowledgeBaseDeleteRequest = {
  uuid?: string;
  ingestionId?: string;
  knowledge_base_uuid?: string;
};

type AgentIntegrationListRequest = {
  page?: number;
  limit?: number;
  search?: string;
};

type AgentIntegrationCreateRequest = {
  domain?: string;
  agentId?: string;
  agent_uuid?: string;
  type?: string;
};

type AgentIntegrationDeleteRequest = {
  domainId?: string;
  uuid?: string;
};

export class AiRepository {
  private static normalizeIntegrationDomain = (domain: any): string => {
    const rawDomain = String(domain || "").trim().toLowerCase();
    if (!rawDomain) return "";

    try {
      const url = new URL(rawDomain.includes("://") ? rawDomain : `https://${rawDomain}`);
      return String(url.hostname || "").replace(/\.$/, "");
    } catch {
      return "";
    }
  };

  private static applyListFilters = (
    where: Record<string, any>,
    filters: Array<{ key?: string; value?: any }> = [],
  ) => {
    filters.forEach((filter) => {
      if (
        !filter?.key ||
        filter.value === undefined ||
        filter.value === null ||
        filter.value === ""
      ) {
        return;
      }

      where[filter.key] = Array.isArray(filter.value)
        ? { [Op.in]: filter.value }
        : filter.value;
    });
  };

  private static applyDateFilters = (
    where: Record<string, any>,
    dateFilters?: { from?: Date | string; to?: Date | string },
    field = "created_at",
  ) => {
    const formatDate = (date: Date | string, boundary: "start" | "end") => {
      if (date instanceof Date) {
        const isoDate = date.toISOString().split("T")[0];
        return `${isoDate} ${boundary === "start" ? "00:00:00" : "23:59:59"}`;
      }

      return date.length === 10
        ? `${date} ${boundary === "start" ? "00:00:00" : "23:59:59"}`
        : date;
    };

    if (dateFilters?.from && dateFilters?.to) {
      where[field] = {
        [Op.between]: [
          formatDate(dateFilters.from, "start"),
          formatDate(dateFilters.to, "end"),
        ],
      };
    } else if (dateFilters?.from) {
      where[field] = { [Op.gte]: formatDate(dateFilters.from, "start") };
    } else if (dateFilters?.to) {
      where[field] = { [Op.lte]: formatDate(dateFilters.to, "end") };
    }
  };

  private static normalizeDidUuidArray(value: unknown): string[] {
    if (Array.isArray(value)) {
      return value.filter(
        (did): did is string =>
          typeof did === "string" && did.trim().length > 0,
      );
    }

    if (typeof value === "string") {
      const trimmedValue = value.trim();
      if (!trimmedValue) return [];

      try {
        const parsedValue = JSON.parse(trimmedValue);
        if (Array.isArray(parsedValue)) {
          return parsedValue.filter(
            (did): did is string =>
              typeof did === "string" && did.trim().length > 0,
          );
        }
      } catch (_error) {
        // Non-JSON string, treat as a single DID value.
      }

      return [trimmedValue];
    }

    return [];
  }

  static createKnowledgeBase = async (
    tenantDbName: string,
    tenantCompanyUuid: string,
    request: KnowledgeBaseCreateRequest,
  ): Promise<any> => {
    const sequelizeInstance = getSequelizeInstance(tenantDbName);
    const transaction = await sequelizeInstance.transaction();
    const AiKnowledgeBase = initAiKnowledgeBaseModel(sequelizeInstance);
    const AiKnowledgeChunk = initAiKnowledgeChunkModel(sequelizeInstance);

    try {
      const knowledgeBase = await AiKnowledgeBase.create(
        {
          company_uuid: tenantCompanyUuid,
          uuid: request.uuid || undefined,
          name: request.name,
          source_type: request.source_type,
          source_url: request.source_url || null,
          file_name: request.file_name || null,
          raw_text: request.raw_text || null,
          metadata: (request.metadata || null) as unknown as JSON,
          status: request.status || "ready",
        } as any,
        { transaction },
      );

      const chunks = (request.chunks || [])
        .map((chunk, index) => ({
          company_uuid: tenantCompanyUuid,
          uuid: chunk.uuid || undefined,
          knowledge_base_uuid: knowledgeBase.uuid,
          chunk_index: index,
          content: chunk.content,
          metadata: (chunk.metadata || null) as unknown as JSON,
          token_count: chunk.token_count || null,
          embedding_status: chunk.embedding_status || "pending",
          vector_key: chunk.vector_key || null,
        }))
        .filter((chunk) => chunk.content.trim().length > 0);

      if (chunks.length) {
        await AiKnowledgeChunk.bulkCreate(chunks as any[], { transaction });
      }

      await transaction.commit();

      return {
        ...knowledgeBase.toJSON(),
        chunk_count: chunks.length,
      };
    } catch (error: any) {
      await transaction.rollback();
      throw new HttpException(422, error.message);
    }
  };

  static updateKnowledgeBase = async (
    tenantDbName: string,
    tenantCompanyUuid: string,
    request: KnowledgeBaseUpdateRequest,
  ): Promise<any> => {
    const knowledgeBaseUuid = String(
      request.uuid || request.ingestionId || request.knowledge_base_uuid || "",
    ).trim();

    if (!knowledgeBaseUuid) {
      throw new HttpException(422, "Knowledge base id is required");
    }

    const sequelizeInstance = getSequelizeInstance(tenantDbName);
    const transaction = await sequelizeInstance.transaction();
    const AiKnowledgeBase = initAiKnowledgeBaseModel(sequelizeInstance);
    const AiKnowledgeChunk = initAiKnowledgeChunkModel(sequelizeInstance);

    try {
      const knowledgeBase = await AiKnowledgeBase.findOne({
        where: {
          company_uuid: tenantCompanyUuid,
          uuid: knowledgeBaseUuid,
        },
        transaction,
      });

      if (!knowledgeBase) {
        throw new HttpException(404, "Knowledge base not found");
      }

      const updateValues: Record<string, unknown> = {};
      if (request.raw_text !== undefined) {
        updateValues.raw_text = request.raw_text || null;
      }
      if (request.metadata !== undefined) {
        updateValues.metadata = (request.metadata || null) as unknown as JSON;
      }
      if (request.status) {
        updateValues.status = request.status;
      }

      if (Object.keys(updateValues).length) {
        await knowledgeBase.update(updateValues as any, { transaction });
      }

      if (Array.isArray(request.chunks)) {
        await AiKnowledgeChunk.destroy({
          where: {
            company_uuid: tenantCompanyUuid,
            knowledge_base_uuid: knowledgeBaseUuid,
          },
          force: true,
          transaction,
        });

        const chunks = request.chunks
          .map((chunk, index) => ({
            company_uuid: tenantCompanyUuid,
            uuid: chunk.uuid || undefined,
            knowledge_base_uuid: knowledgeBaseUuid,
            chunk_index: index,
            content: chunk.content,
            metadata: (chunk.metadata || null) as unknown as JSON,
            token_count: chunk.token_count || null,
            embedding_status: chunk.embedding_status || "pending",
            vector_key: chunk.vector_key || null,
          }))
          .filter((chunk) => chunk.content.trim().length > 0);

        if (chunks.length) {
          await AiKnowledgeChunk.bulkCreate(chunks as any[], { transaction });
        }
      }

      await transaction.commit();

      const chunkCount = Array.isArray(request.chunks)
        ? request.chunks.filter((chunk) => String(chunk.content || "").trim()).length
        : await AiKnowledgeChunk.count({
            where: {
              company_uuid: tenantCompanyUuid,
              knowledge_base_uuid: knowledgeBaseUuid,
            },
          });

      return {
        ...knowledgeBase.toJSON(),
        ...updateValues,
        chunk_count: chunkCount,
      };
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  };

  static knowledgeBaseList = async (
    tenantDbName: string,
    tenantCompanyUuid: string,
    request: KnowledgeBaseListRequest,
  ): Promise<any> => {
    const page = Number(request.page || 1);
    const limit = Number(request.limit || 25);
    const where: Record<string, any> = { company_uuid: tenantCompanyUuid };

    if (request.search) {
      where.name = { [Op.like]: `%${request.search}%` };
    }

    if (request.source_type) {
      where.source_type = request.source_type;
    }

    const sequelizeInstance = getSequelizeInstance(tenantDbName);
    const AiKnowledgeBase = initAiKnowledgeBaseModel(sequelizeInstance);

    const { count, rows } = await AiKnowledgeBase.findAndCountAll({
      attributes: [
        "uuid",
        "name",
        "source_type",
        "source_url",
        "file_name",
        "metadata",
        "status",
        "created_at",
        "updated_at",
      ],
      where,
      limit,
      offset: (page - 1) * limit,
      order: [["updated_at", "DESC"]],
    });

    return {
      limit,
      currentPage: page,
      totalItems: count,
      totalPages: Math.ceil(count / limit),
      rows,
    };
  };

  static knowledgeChunks = async (
    tenantDbName: string,
    tenantCompanyUuid: string,
    request: KnowledgeChunkListRequest,
  ): Promise<any[]> => {
    const knowledgeBaseUuids = (request.knowledge_base_uuids || [])
      .map((uuid) => String(uuid || "").trim())
      .filter(Boolean);

    if (!knowledgeBaseUuids.length) {
      return [];
    }

    const sequelizeInstance = getSequelizeInstance(tenantDbName);
    const AiKnowledgeChunk = initAiKnowledgeChunkModel(sequelizeInstance);

    return AiKnowledgeChunk.findAll({
      attributes: [
        "uuid",
        "knowledge_base_uuid",
        "chunk_index",
        "content",
        "metadata",
        "embedding_status",
        "vector_key",
      ],
      where: {
        company_uuid: tenantCompanyUuid,
        knowledge_base_uuid: { [Op.in]: knowledgeBaseUuids },
      },
      order: [
        ["knowledge_base_uuid", "ASC"],
        ["chunk_index", "ASC"],
      ],
    });
  };

  static deleteKnowledgeBase = async (
    tenantDbName: string,
    tenantCompanyUuid: string,
    request: KnowledgeBaseDeleteRequest,
  ): Promise<{ uuid: string }> => {
    const knowledgeBaseUuid = String(
      request.uuid || request.ingestionId || request.knowledge_base_uuid || "",
    ).trim();

    if (!knowledgeBaseUuid) {
      throw new HttpException(422, "Knowledge base id is required");
    }

    const sequelizeInstance = getSequelizeInstance(tenantDbName);
    const transaction = await sequelizeInstance.transaction();
    const AiKnowledgeBase = initAiKnowledgeBaseModel(sequelizeInstance);
    const AiKnowledgeChunk = initAiKnowledgeChunkModel(sequelizeInstance);

    try {
      const deletedCount = await AiKnowledgeBase.destroy({
        where: {
          company_uuid: tenantCompanyUuid,
          uuid: knowledgeBaseUuid,
        },
        transaction,
      });

      if (!deletedCount) {
        throw new HttpException(404, "Knowledge base not found");
      }

      await AiKnowledgeChunk.destroy({
        where: {
          company_uuid: tenantCompanyUuid,
          knowledge_base_uuid: knowledgeBaseUuid,
        },
        transaction,
      });

      await transaction.commit();

      return { uuid: knowledgeBaseUuid };
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  };

  /* * AI Receptionist */
  static createAgent = async (
    tenantDbName: string,
    tenantCompanyUuid: string,
    aiAgentData: AiAgentRequest,
  ): Promise<AiAgent | null> => {
    const sequelizeInstance = getSequelizeInstance(tenantDbName);
    const transaction = await sequelizeInstance.transaction();

    // Initialize the Model with appropriate Sequelize Instance
    const AiAgent = initAiAgentModel(sequelizeInstance);

    try {
      const payload: Record<string, unknown> = {
        company_uuid: tenantCompanyUuid,
        agent_uuid: aiAgentData?.agent_uuid,
        widgetKey: aiAgentData?.widgetKey,
        agentName: aiAgentData?.agentName,
        company: aiAgentData?.company,
        role: aiAgentData?.role,
        description: aiAgentData?.description,
        agentType: aiAgentData?.agentType,
        systemPrompt: aiAgentData?.systemPrompt,
        firstMessage: aiAgentData?.firstMessage,
        additionalSystemPrompt: aiAgentData?.additionalSystemPrompt,
        useMessageExactly: aiAgentData?.useMessageExactly,
        language: aiAgentData?.language,
        agentVoice: aiAgentData?.agentVoice,
        text_uuid: aiAgentData?.text_uuid,
        url_uuid: aiAgentData?.url_uuid,
        pdf_uuid: aiAgentData?.pdf_uuid,
        site_uuid: aiAgentData?.site_uuid,
        forward_call_actions: aiAgentData?.forward_call_actions,
      };
      const aiAgent = await AiAgent.create(payload as any, { transaction });

      // Commit the transaction
      await transaction.commit();

      return aiAgent;
    } catch (error: any) {
      // Rollback the transaction in case of any errors
      await transaction.rollback();
      console.error("Error creating Greeting: ", error);
      return null;
    }
  };

  static updateAiAgent = async (
    tenantDbName: string,
    tenantCompanyUuid: string,
    aiAgentData: UpdateAiAgentRequest,
  ): Promise<null | AiAgent> => {
    const sequelizeInstance = getSequelizeInstance(tenantDbName);
    const transaction = await sequelizeInstance.transaction();

    // Initialize the Model with appropriate Sequelize Instance
    const AiAgent = initAiAgentModel(sequelizeInstance);

    try {
      const checkAiAgentExist = await AiAgent.findOne({
        where: {
          agent_uuid: aiAgentData?.agent_uuid,
          company_uuid: tenantCompanyUuid,
        },
      });

      if (!checkAiAgentExist)
        throw new HttpException(422, `Ai Agent does not exist`);

      await AiAgent.update(aiAgentData, {
        where: {
          agent_uuid: aiAgentData?.agent_uuid,
        },
      });

      // Commit the transaction
      await transaction.commit();
      return await AiAgent.findOne({
        where: {
          agent_uuid: aiAgentData?.agent_uuid,
        },
      });
    } catch (error: any) {
      // Rollback the transaction in case of any errors
      await transaction.rollback();
      throw new HttpException(422, error.message);
    }
  };

  static updateDIDToAiAgent = async (
    tenantDbName: string,
    tenantCompanyUuid: string,
    aiAgentData: UpdateDIDToAiAgentRequest,
  ): Promise<null | boolean> => {
    const sequelizeInstance = getSequelizeInstance(tenantDbName);
    const transaction = await sequelizeInstance.transaction();

    // Initialize the Model with appropriate Sequelize Instance
    const AiAgent = initAiAgentModel(sequelizeInstance);

    try {
      const checkAiAgentExist = await AiAgent.findOne({
        where: {
          agent_uuid: aiAgentData?.agent_uuid,
          company_uuid: tenantCompanyUuid,
        },
      });

      if (!checkAiAgentExist)
        throw new HttpException(422, `Ai Agent does not exist`);

      const incomingDidUuid = aiAgentData?.did_uuid;

      const didUuidArray = AiRepository.normalizeDidUuidArray(
        checkAiAgentExist?.did_uuid,
      );

      if (incomingDidUuid && !didUuidArray.includes(incomingDidUuid)) {
        didUuidArray.push(incomingDidUuid);

        await AiAgent.update(
          { did_uuid: didUuidArray as unknown as JSON },
          {
            where: {
              agent_uuid: aiAgentData?.agent_uuid,
            },
          },
        );
      }

      // Commit the transaction
      await transaction.commit();

      return true;
    } catch (error: any) {
      // Rollback the transaction in case of any errors
      await transaction.rollback();
      throw new HttpException(422, error.message);
    }
  };

  static removeDIDToAiAgent = async (
    tenantDbName: string,
    tenantCompanyUuid: string,
    aiAgentData: UpdateDIDToAiAgentRequest,
  ): Promise<null | boolean> => {
    const sequelizeInstance = getSequelizeInstance(tenantDbName);
    const transaction = await sequelizeInstance.transaction();

    // Initialize the Model with appropriate Sequelize Instance
    const AiAgent:any = initAiAgentModel(sequelizeInstance);

    try {
      const checkAiAgentExist = await AiAgent.findOne({
        where: {
          agent_uuid: aiAgentData?.agent_uuid,
          company_uuid: tenantCompanyUuid,
        },
      });

      if (!checkAiAgentExist)
        throw new HttpException(422, `Ai Agent does not exist`);

      const incomingDidUuid = aiAgentData?.did_uuid;
      const didUuidArray = AiRepository.normalizeDidUuidArray(
        checkAiAgentExist?.did_uuid,
      );

      if (incomingDidUuid) {
        const updatedDidUuidArray = didUuidArray.filter(
          (did) => did != incomingDidUuid,
        );
        await AiAgent.update(
          {
            did_uuid: (updatedDidUuidArray.length
              ? updatedDidUuidArray
              : null) as unknown as JSON,
          },
          {
            where: {
              agent_uuid: aiAgentData?.agent_uuid,
            },
          },
        );
      }

      // Commit the transaction
      await transaction.commit();

      return true;
    } catch (error:any) {
      // Rollback the transaction in case of any errors
      await transaction.rollback();
      throw new HttpException(422, error.message);
    }
  };

  static agentList = async (
    tenantDbName: string,
    tenantCompanyUuid: string,
    agentData: AiAgentListRequest,
  ): Promise<any | null> => {
    const page = agentData.page || 1;
    const limit = agentData.limit || 25;
    const sortBy = agentData?.sort?.key ?? "updated_at";
    const sortOrder = agentData?.sort?.desc === "ASC" ? "ASC" : "DESC";
    const search = agentData?.search ?? null;

    const where = { company_uuid: tenantCompanyUuid } as any;

    if (search) {
      where.agentName = { [Op.like]: `%${search}%` };
    }
    const statusCountWhere = { ...where };

    AiRepository.applyListFilters(
      where,
      agentData?.filters || agentData?.filter || [],
    );

    const sequelizeInstance = getSequelizeInstance(tenantDbName);

    // Initialize the Model with appropriate Sequelize Instance
    const AiAgent:any = initAiAgentModel(sequelizeInstance);

    const agentAttributes = [
        "uuid",
        "agentName",
        "agentType",
        "company",
        "role",
        "description",
        "status",
        "systemPrompt",
        "language",
        "agentVoice",
        "text_uuid",
        "url_uuid",
        "pdf_uuid",
        "did_uuid",
        "site_uuid",
        "agent_uuid",
        "widgetKey",
        "forward_call_actions",
        "useMessageExactly",
        "firstMessage",
        "company_uuid",
        "created_at",
        "updated_at",
        [
          literal(`(
            SELECT COUNT(*)
            FROM call_history AS callHistory
            WHERE callHistory.forward_type = 'AI'
              AND callHistory.forward_value = \`AiAgent\`.\`agent_uuid\`
              AND callHistory.is_deleted = 'N'
              AND callHistory.start_stamp >= DATE_SUB(NOW(), INTERVAL 7 DAY)
          )`),
          "calls_handled",
        ],
        [
          literal(`(
            SELECT COALESCE(ROUND(AVG(callHistory.billsec)), 0)
            FROM call_history AS callHistory
            WHERE callHistory.forward_type = 'AI'
              AND callHistory.forward_value = \`AiAgent\`.\`agent_uuid\`
              AND callHistory.is_deleted = 'N'
              AND callHistory.start_stamp >= DATE_SUB(NOW(), INTERVAL 7 DAY)
          )`),
          "average_call_duration",
        ],
      ];

    const agentListPromise = AiAgent.findAndCountAll({
      distinct: true,
      attributes: ["uuid"],
      where,
      limit,
      offset: (page - 1) * limit,
      order: [[sortBy, sortOrder]],
      benchmark: true,
      raw: true,
    }).then(async ({ count, rows }: any) => {
      const pageUuids = (rows as Array<{ uuid?: string }>)
        .map((row) => row.uuid)
        .filter((uuid): uuid is string => Boolean(uuid));

      if (!pageUuids.length) {
        return { count, rows: [] };
      }

      const rowOrder = new Map(
        pageUuids.map((uuid, index) => [uuid, index]),
      );
      const pageRows = await AiAgent.findAll({
        attributes: agentAttributes,
        where: {
          ...where,
          uuid: { [Op.in]: pageUuids },
        },
        benchmark: true,
      });

      pageRows.sort((first: any, second: any) => {
        const firstIndex = rowOrder.get(first.getDataValue("uuid")) ?? 0;
        const secondIndex = rowOrder.get(second.getDataValue("uuid")) ?? 0;
        return firstIndex - secondIndex;
      });

      return { count, rows: pageRows };
    });

    const agentUuidsPromise = AiAgent.findAll({
      attributes: ["agent_uuid"],
      where,
      raw: true,
    }).then((agents: any) =>
      (agents as Array<{ agent_uuid?: string | null }>)
        .map((agent) => agent.agent_uuid)
        .filter((agentUuid): agentUuid is string => Boolean(agentUuid)),
    );

    const CallsHistory:any = initCallsHistoryModel(sequelizeInstance);
    const overallCallMetricsPromise = agentUuidsPromise.then((agentUuids: any) => {
      if (!agentUuids.length) {
        return { calls_handled: 0, average_call_duration: 0 };
      }

      return CallsHistory.findOne({
        attributes: [
          [literal("COUNT(*)"), "calls_handled"],
          [
            literal("COALESCE(ROUND(AVG(billsec)), 0)"),
            "average_call_duration",
          ],
        ],
        where: {
          forward_type: "AI",
          forward_value: { [Op.in]: agentUuids },
          is_deleted: "N",
          start_stamp: {
            [Op.gte]: literal("DATE_SUB(NOW(), INTERVAL 7 DAY)"),
          },
        } as any,
        raw: true,
      }) as Promise<any>;
    });
    const agentStatusCountsPromise = AiAgent.findOne({
      attributes: [
        [literal("COUNT(*)"), "all"],
        [
          literal("SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END)"),
          "active",
        ],
        [
          literal("SUM(CASE WHEN status = 'inactive' THEN 1 ELSE 0 END)"),
          "inactive",
        ],
      ],
      where: statusCountWhere,
      raw: true,
    }).then((statusCounts: any) => ({
      all: Number(statusCounts?.all || 0),
      active: Number(statusCounts?.active || 0),
      inactive: Number(statusCounts?.inactive || 0),
    }));

    const [{ count, rows }, overallCallMetrics, agentStatusCounts] = await Promise.all([
      agentListPromise,
      overallCallMetricsPromise,
      agentStatusCountsPromise,
    ]);

    const totalPages = Math.ceil(count / limit);

    return {
      limit,
      currentPage: page,
      totalItems: count,
      counts: agentStatusCounts,
      totalPages,
      rows,
      calls_handled: Number(overallCallMetrics?.calls_handled || 0),
      average_call_duration: Number(
        overallCallMetrics?.average_call_duration || 0,
      ),
    };
  };

  static agentAnalytics = async (
    tenantDbName: string,
    tenantCompanyUuid: string,
    agentData: AiAgentAnalyticsRequest,
  ): Promise<AgentAnalyticsResponse> => {
    try {
      const sequelizeInstance = getSequelizeInstance(tenantDbName);
      const requestedAgentUuid = agentData?.agent_uuid?.trim() || null;
      const agentFilter = requestedAgentUuid
        ? "AND agent.agent_uuid = :requestedAgentUuid"
        : "";
      const rows = await sequelizeInstance.query<AgentAnalyticsRow>(
        `
          SELECT
            agent.agent_uuid,
            agent.agentName AS agent_name,
            DATE(callHistory.start_stamp) AS call_date,
            HOUR(callHistory.start_stamp) AS call_hour,
            COUNT(callHistory.id) AS total_calls,
            SUM(
              CASE WHEN callHistory.direction = 'Inbound' THEN 1 ELSE 0 END
            ) AS inbound_calls,
            COALESCE(SUM(callHistory.billsec), 0) AS total_duration,
            COUNT(callHistory.billsec) AS duration_count
          FROM ai_receptionists AS agent
          LEFT JOIN call_history AS callHistory
            ON callHistory.forward_type = 'AI'
            AND callHistory.forward_value = agent.agent_uuid
            AND callHistory.is_deleted = 'N'
            AND callHistory.start_stamp >= DATE_SUB(NOW(), INTERVAL 7 DAY)
          WHERE agent.company_uuid = :tenantCompanyUuid
            AND agent.deleted_at IS NULL
            AND agent.agent_uuid IS NOT NULL
            AND agent.agent_uuid != ''
            ${agentFilter}
          GROUP BY
            agent.agent_uuid,
            agent.agentName,
            DATE(callHistory.start_stamp),
            HOUR(callHistory.start_stamp)
        `,
        {
          replacements: {
            tenantCompanyUuid,
            requestedAgentUuid,
          },
          type: QueryTypes.SELECT,
        },
      );

      const dailyDistribution = new Map<
        string,
        {
          date: string;
          calls_handled: number;
          hourly_breakdown: Array<{
            hour: number;
            calls_handled: number;
          }>;
        }
      >();
      const hourlyDistribution = new Map<number, number>();
      const receptionistDistribution = new Map<
        string,
        {
          agent_uuid: string;
          agent_name: string | null;
          total_calls: number;
        }
      >();
      let callsHandled = 0;
      let totalDuration = 0;
      let durationCount = 0;

      rows.forEach((row) => {
        const totalCalls = Number(row.total_calls || 0);
        const inboundCalls = Number(row.inbound_calls || 0);
        callsHandled += totalCalls;
        totalDuration += Number(row.total_duration || 0);
        durationCount += Number(row.duration_count || 0);

        const receptionist = receptionistDistribution.get(row.agent_uuid) || {
          agent_uuid: row.agent_uuid,
          agent_name: row.agent_name,
          total_calls: 0,
        };
        receptionist.total_calls += totalCalls;
        receptionistDistribution.set(row.agent_uuid, receptionist);

        if (
          !inboundCalls ||
          row.call_date === null ||
          row.call_hour === null
        ) {
          return;
        }

        const hour = Number(row.call_hour);
        const day = dailyDistribution.get(row.call_date) || {
          date: row.call_date,
          calls_handled: 0,
          hourly_breakdown: [],
        };
        const existingHour = day.hourly_breakdown.find(
          (item) => item.hour === hour,
        );
        day.calls_handled += inboundCalls;
        if (existingHour) {
          existingHour.calls_handled += inboundCalls;
        } else {
          day.hourly_breakdown.push({
            hour,
            calls_handled: inboundCalls,
          });
        }
        dailyDistribution.set(row.call_date, day);
        hourlyDistribution.set(
          hour,
          (hourlyDistribution.get(hour) || 0) + inboundCalls,
        );
      });

      return {
        calls_handled: callsHandled,
        average_call_duration: durationCount
          ? Math.round(totalDuration / durationCount)
          : 0,
        daily_inbound_call_distribution: Array.from(
          dailyDistribution.values(),
        )
          .map((day) => ({
            ...day,
            hourly_breakdown: day.hourly_breakdown.sort(
              (first, second) => first.hour - second.hour,
            ),
          }))
          .sort((first, second) => first.date.localeCompare(second.date)),
        hour_of_day_distribution: Array.from(
          hourlyDistribution,
          ([hour, calls_handled]) => ({ hour, calls_handled }),
        ).sort((first, second) => first.hour - second.hour),
        per_receptionist_breakdown: Array.from(
          receptionistDistribution.values(),
        ).sort((first, second) =>
          (first.agent_name || "").localeCompare(second.agent_name || ""),
        ),
      };
    } catch (error: any) {
      throw new HttpException(error?.status || 422, error?.message);
    }
  };

  static getAgentById = async (
    tenantDbName: string,
    tenantCompanyUuid: string,
    agentData: AiAgentDeleteRequest,
  ): Promise<any | null> => {
    const sequelizeInstance = getSequelizeInstance(tenantDbName);

    const AiAgent = initAiAgentModel(sequelizeInstance);
    const AiChatAgent = initAiChatAgentModel(sequelizeInstance);
    const AiAgentIntegration = initAiAgentIntegrationModel(sequelizeInstance);
    const where = {
      company_uuid: tenantCompanyUuid,
      ...(agentData?.widgetKey || agentData?.widget_key
        ? { widgetKey: agentData?.widgetKey || agentData?.widget_key }
        : { agent_uuid: agentData?.uuid }),
    } as any;

    const [aiAgent, aiChatAgent] = await Promise.all([
      AiAgent.findOne({
        attributes: [
          "uuid",
          "agentName",
          "agentType",
          "status",
          "systemPrompt",
          "firstMessage",
          "language",
          "agentVoice",
          "text_uuid",
          "url_uuid",
          "pdf_uuid",
          "did_uuid",
          "site_uuid",
          "agent_uuid",
          "widgetKey",
          "forward_call_actions",
          "company_uuid",
          "created_at",
          "additionalSystemPrompt",
          "useMessageExactly",
        ],
        where,
      }),
      AiChatAgent.findOne({
        attributes: [
          "uuid",
          "agentName",
          "agentType",
          "status",
          "systemPrompt",
          "firstMessage",
          "language",
          "agentVoice",
          "text_uuid",
          "url_uuid",
          "pdf_uuid",
          "did_uuid",
          "site_uuid",
          "agent_uuid",
          "integration_uuid",
          "widgetKey",
          "forward_call_actions",
          "company_uuid",
          "created_at",
          "additionalSystemPrompt",
          "useMessageExactly",
          "widgetHeaderColor",
          "widgetBubbleBackground",
          "widgetBubbleTextColor",
          "widgetIconColor",
          "widgetSendButtonColor",
          "widgetLoaderColor",
        ],
        where,
      }),
    ]);

    const agent = aiAgent || aiChatAgent;
    const domain = AiRepository.normalizeIntegrationDomain(agentData?.domain);
    const isWidgetLookup = Boolean(agentData?.widgetKey || agentData?.widget_key);

    if (agent && domain && isWidgetLookup) {
      const integrations = await AiAgentIntegration.findAll({
        attributes: ["uuid", "domain"],
        where: {
          company_uuid: tenantCompanyUuid,
          agent_uuid: agent.agent_uuid,
          status: "active",
        },
      });

      const matchedIntegration = integrations.find((integration: any) => {
        return AiRepository.normalizeIntegrationDomain(integration?.domain) === domain;
      });

      if (!matchedIntegration) return null;

      const runtimeAgent = agent as any;
      if (!runtimeAgent.integration_uuid && matchedIntegration.uuid) {
        runtimeAgent.setDataValue("integration_uuid", matchedIntegration.uuid);
      }
    }

    return agent || null;
  };

  static agentById = async (
    tenantDbName: string,
    tenantCompanyUuid: string,
    agentData: AiAgentDeleteRequest,
  ): Promise<any | null> => {
    const sequelizeInstance = getSequelizeInstance(tenantDbName);

    // Initialize the Model with appropriate Sequelize Instance
    const AiAgent = initAiAgentModel(sequelizeInstance);

    const aiAgent = await AiAgent.findOne({
      attributes: [
        "uuid",
        "agentName",
        "agentType",
        "status",
        "systemPrompt",
        "firstMessage",
        "language",
        "agentVoice",
        "text_uuid",
        "url_uuid",
        "pdf_uuid",
        "did_uuid",
        "site_uuid",
        "agent_uuid",
        "integration_uuid",
        "widgetKey",
        "forward_call_actions",
        "company_uuid",
        "created_at",
        "additionalSystemPrompt",
        "useMessageExactly",
      ],
      where: {
        company_uuid: tenantCompanyUuid,
        ...(agentData?.widgetKey || agentData?.widget_key
          ? { widgetKey: agentData?.widgetKey || agentData?.widget_key }
          : { agent_uuid: agentData?.uuid }),
      },
    });

    return aiAgent || null;
  };

  static deleteAiAgent = async (
    tenantDbName: string,
    tenantCompanyUuid: string,
    agentData: AiAgentDeleteRequest,
  ): Promise<any> => {
    const sequelizeInstance = getSequelizeInstance(tenantDbName);
    const transaction = await sequelizeInstance.transaction();

    // Initialize the Model with appropriate Sequelize Instance
    const AiAgent = initAiAgentModel(sequelizeInstance);
    const AiAgentIntegration = initAiAgentIntegrationModel(sequelizeInstance);

    try {
      const deleteAgent = await AiAgent.destroy({
        where: {
          agent_uuid: agentData?.uuid,
          company_uuid: tenantCompanyUuid,
        },
        transaction,
      });

      if (deleteAgent > 0) {
        await AiAgentIntegration.destroy({
          where: {
            agent_uuid: agentData?.uuid,
            company_uuid: tenantCompanyUuid,
          },
          transaction,
        });
        await transaction.commit();
        return deleteAgent;
      } else {
        throw new HttpException(422, `No record found with the given UUID`);
      }
    } catch (error: any) {
      await transaction.rollback();
      throw new HttpException(422, `${error?.message}`);
    }
  };
  /* * AI Receptionist */

  /* * AI Chat Agent */
  static createChatAgent = async (
    tenantDbName: string,
    tenantCompanyUuid: string,
    aiAgentData: AiChatAgentRequest,
  ): Promise<AiChatAgent | null> => {
    const sequelizeInstance = getSequelizeInstance(tenantDbName);
    const transaction = await sequelizeInstance.transaction();

    // Initialize the Model with appropriate Sequelize Instance
    const AiChatAgent = initAiChatAgentModel(sequelizeInstance);

    try {
      const payload: Record<string, unknown> = {
        company_uuid: tenantCompanyUuid,
        agent_uuid: aiAgentData?.agent_uuid,
        integration_uuid: aiAgentData?.integration_uuid,
        widgetKey: aiAgentData?.widgetKey,
        agentName: aiAgentData?.agentName,
        company: aiAgentData?.company,
        role: aiAgentData?.role,
        description: aiAgentData?.description,
        agentType: aiAgentData?.agentType,
        systemPrompt: aiAgentData?.systemPrompt,
        firstMessage: aiAgentData?.firstMessage,
        additionalSystemPrompt: aiAgentData?.additionalSystemPrompt,
        useMessageExactly: aiAgentData?.useMessageExactly,
        language: aiAgentData?.language,
        agentVoice: aiAgentData?.agentVoice,
        text_uuid: aiAgentData?.text_uuid,
        url_uuid: aiAgentData?.url_uuid,
        pdf_uuid: aiAgentData?.pdf_uuid,
        site_uuid: aiAgentData?.site_uuid,
        did_uuid: aiAgentData?.did_uuid,
        forward_call_actions: aiAgentData?.forward_call_actions,
        widgetHeaderColor: aiAgentData?.widgetHeaderColor,
        widgetBubbleBackground: aiAgentData?.widgetBubbleBackground,
        widgetBubbleTextColor: aiAgentData?.widgetBubbleTextColor,
        widgetIconColor: aiAgentData?.widgetIconColor,
        widgetSendButtonColor: aiAgentData?.widgetSendButtonColor,
        widgetLoaderColor: aiAgentData?.widgetLoaderColor,
      };
      const aiAgent = await AiChatAgent.create(payload as any, { transaction });

      // Commit the transaction
      await transaction.commit();

      return aiAgent;
    } catch (error: any) {
      // Rollback the transaction in case of any errors
      await transaction.rollback();
      console.error("Error creating Greeting: ", error);
      return null;
    }
  };

  static updateAiChatAgent = async (
    tenantDbName: string,
    tenantCompanyUuid: string,
    aiAgentData: UpdateAiChatAgentRequest,
  ): Promise<null | AiChatAgent> => {
    const sequelizeInstance = getSequelizeInstance(tenantDbName);
    const transaction = await sequelizeInstance.transaction();

    // Initialize the Model with appropriate Sequelize Instance
    const AiChatAgent = initAiChatAgentModel(sequelizeInstance);

    try {
      const checkAiAgentExist = await AiChatAgent.findOne({
        where: {
          agent_uuid: aiAgentData?.agent_uuid,
          company_uuid: tenantCompanyUuid,
        },
      });

      if (!checkAiAgentExist)
        throw new HttpException(422, `Ai Agent does not exist`);

      await AiChatAgent.update(aiAgentData as any, {
        where: {
          agent_uuid: aiAgentData?.agent_uuid,
        },
      });

      // Commit the transaction
      await transaction.commit();
      return await AiChatAgent.findOne({
        where: {
          agent_uuid: aiAgentData?.agent_uuid,
        },
      });
    } catch (error: any) {
      // Rollback the transaction in case of any errors
      await transaction.rollback();
      throw new HttpException(422, error.message);
    }
  };

  static updateDIDToAiChatAgent = async (
    tenantDbName: string,
    tenantCompanyUuid: string,
    aiAgentData: UpdateDIDToAiAgentRequest,
  ): Promise<null | boolean> => {
    const sequelizeInstance = getSequelizeInstance(tenantDbName);
    const transaction = await sequelizeInstance.transaction();

    // Initialize the Model with appropriate Sequelize Instance
    const AiChatAgent = initAiChatAgentModel(sequelizeInstance);

    try {
      const checkAiAgentExist = await AiChatAgent.findOne({
        where: {
          agent_uuid: aiAgentData?.agent_uuid,
          company_uuid: tenantCompanyUuid,
        },
      });

      if (!checkAiAgentExist)
        throw new HttpException(422, `Ai Agent does not exist`);

      const incomingDidUuid = aiAgentData?.did_uuid;
      const didUuidArray = AiRepository.normalizeDidUuidArray(
        checkAiAgentExist?.did_uuid,
      );

      if (incomingDidUuid && !didUuidArray.includes(incomingDidUuid)) {
        didUuidArray.push(incomingDidUuid);

        await AiChatAgent.update(
          { did_uuid: JSON.stringify(didUuidArray) as unknown as JSON },
          {
            where: {
              agent_uuid: aiAgentData?.agent_uuid,
            },
          },
        );
      }

      // Commit the transaction
      await transaction.commit();

      return true;
    } catch (error: any) {
      // Rollback the transaction in case of any errors
      await transaction.rollback();
      throw new HttpException(422, error.message);
    }
  };

  static chatAgentList = async (
    tenantDbName: string,
    tenantCompanyUuid: string,
    agentData: AiAgentListRequest,
  ): Promise<any | null> => {
    const page = agentData.page || 1;
    const limit = agentData.limit || 25;
    const sortBy = agentData.sort?.key ?? "updated_at";
    const sortOrder = agentData.sort?.desc === 'ASC' ? "ASC" : "DESC";
    const search = agentData?.search ?? null;

    const where = { company_uuid: tenantCompanyUuid } as any;

    if (search) {
      where.agentName = { [Op.like]: `%${search}%` };
    }

    // AiRepository.applyDateFilters(
    //   where,
    //   agentData?.date_filters || agentData?.filter_date,
    // );

    const statusCountWhere = { ...where };

    AiRepository.applyListFilters(
      where,
      agentData?.filters || agentData?.filter || [],
    );

    const sequelizeInstance = getSequelizeInstance(tenantDbName);

    // Initialize the Model with appropriate Sequelize Instance
    const AiChatAgent = initAiChatAgentModel(sequelizeInstance);

    const chatAgentListPromise = AiChatAgent.findAndCountAll({
      distinct: true,
      attributes: [
        "uuid",
        "agentName",
        "agentType",
        "company",
        "role",
        "description",
        "status",
        "systemPrompt",
        "language",
        "agentVoice",
        "text_uuid",
        "url_uuid",
        "pdf_uuid",
        "did_uuid",
        "site_uuid",
        "agent_uuid",
        "integration_uuid",
        "widgetKey",
        "forward_call_actions",
        "useMessageExactly",
        "firstMessage",
        "company_uuid",
        "additionalSystemPrompt",
        "widgetHeaderColor",
        "widgetBubbleBackground",
        "widgetBubbleTextColor",
        "widgetIconColor",
        "widgetSendButtonColor",
        "widgetLoaderColor",
        "created_at",
        "updated_at",
      ],
      where,
      limit,
      offset: (page - 1) * limit,
      order: [[sortBy, sortOrder]],
      benchmark: true,
    });
    const chatAgentStatusCountsPromise = AiChatAgent.findOne({
      attributes: [
        [literal("COUNT(*)"), "all"],
        [
          literal("SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END)"),
          "active",
        ],
        [
          literal("SUM(CASE WHEN status = 'inactive' THEN 1 ELSE 0 END)"),
          "inactive",
        ],
      ],
      where: statusCountWhere,
      raw: true,
    }).then((statusCounts: any) => ({
      all: Number(statusCounts?.all || 0),
      active: Number(statusCounts?.active || 0),
      inactive: Number(statusCounts?.inactive || 0),
    }));

    const [{ count, rows }, chatAgentStatusCounts] = await Promise.all([
      chatAgentListPromise,
      chatAgentStatusCountsPromise,
    ]);

    const totalPages = Math.ceil(count / limit);

    return {
      limit,
      currentPage: page,
      totalItems: count,
      counts: chatAgentStatusCounts,
      totalPages,
      rows,
    };
  };

  static chatAgentById = async (
    tenantDbName: string,
    tenantCompanyUuid: string,
    agentData: AiAgentDeleteRequest,
  ): Promise<any | null> => {
    const sequelizeInstance = getSequelizeInstance(tenantDbName);

    // Initialize the Model with appropriate Sequelize Instance
    const AiChatAgent = initAiChatAgentModel(sequelizeInstance);

    const aiChatAgent = await AiChatAgent.findOne({
      attributes: [
        "uuid",
        "agentName",
        "agentType",
        "status",
        "systemPrompt",
        "language",
        "agentVoice",
        "text_uuid",
        "url_uuid",
        "pdf_uuid",
        "did_uuid",
        "site_uuid",
        "agent_uuid",
        "widgetKey",
        "forward_call_actions",
        "company_uuid",
        "created_at",
        "additionalSystemPrompt",
        "useMessageExactly",
        "firstMessage",
        "widgetHeaderColor",
        "widgetBubbleBackground",
        "widgetBubbleTextColor",
        "widgetIconColor",
        "widgetSendButtonColor",
        "widgetLoaderColor",
      ],
      where: {
        company_uuid: tenantCompanyUuid,
        ...(agentData?.widgetKey || agentData?.widget_key
          ? { widgetKey: agentData?.widgetKey || agentData?.widget_key }
          : { agent_uuid: agentData?.uuid }),
      },
    });

    return aiChatAgent || null;
  };

  static deleteAiChatAgent = async (
    tenantDbName: string,
    tenantCompanyUuid: string,
    agentData: AiAgentDeleteRequest,
  ): Promise<any> => {
    const sequelizeInstance = getSequelizeInstance(tenantDbName);
    const transaction = await sequelizeInstance.transaction();

    // Initialize the Model with appropriate Sequelize Instance
    const AiChatAgent = initAiChatAgentModel(sequelizeInstance);
    const AiAgentIntegration = initAiAgentIntegrationModel(sequelizeInstance);

    try {
      const deleteAgent = await AiChatAgent.destroy({
        where: {
          agent_uuid: agentData?.uuid,
          company_uuid: tenantCompanyUuid,
        },
        transaction,
      });

      if (deleteAgent > 0) {
        await AiAgentIntegration.destroy({
          where: {
            agent_uuid: agentData?.uuid,
            company_uuid: tenantCompanyUuid,
          },
          transaction,
        });
        await transaction.commit();
        return deleteAgent;
      } else {
        throw new HttpException(422, `No record found with the given UUID`);
      }
    } catch (error: any) {
      await transaction.rollback();
      throw new HttpException(422, `${error?.message}`);
    }
  };
  /* * AI Chat Agent */

  static agentIntegrationList = async (
    tenantDbName: string,
    tenantCompanyUuid: string,
    request: AgentIntegrationListRequest,
  ): Promise<any> => {
    const page = Number(request?.page || 1);
    const limit = Number(request?.limit || 25);
    const search = String(request?.search || "").trim();
    const sequelizeInstance = getSequelizeInstance(tenantDbName);
    const AiAgentIntegration = initAiAgentIntegrationModel(sequelizeInstance);
    const AiChatAgent = initAiChatAgentModel(sequelizeInstance);

    const where: Record<string, any> = {
      company_uuid: tenantCompanyUuid,
    };

    if (search) {
      where.domain = { [Op.like]: `%${search}%` };
    }

    const { count, rows } = await AiAgentIntegration.findAndCountAll({
      distinct: true,
      where,
      limit,
      offset: (page - 1) * limit,
      order: [["created_at", "DESC"]],
    });

    const agentIds = Array.from(
      new Set(rows.map((row: any) => row.agent_uuid).filter(Boolean)),
    );
    const agents = agentIds.length
      ? await AiChatAgent.findAll({
          attributes: ["agent_uuid", "agentName", "status", "widgetKey"],
          where: {
            company_uuid: tenantCompanyUuid,
            agent_uuid: { [Op.in]: agentIds },
          },
        })
      : [];
    const agentByUuid = new Map(
      agents.map((agent: any) => [String(agent.agent_uuid), agent]),
    );

    const integrations = rows.map((row: any) => {
      const plain = row.get({ plain: true });
      const agent = agentByUuid.get(String(plain.agent_uuid));

      return {
        ...plain,
        _id: plain.uuid,
        id: plain.uuid,
        agentId: plain.agent_uuid,
        agentName: agent?.agentName || "Unknown",
        agentStatus: agent?.status || null,
        widgetKey: agent?.widgetKey || "",
      };
    });

    return {
      limit,
      currentPage: page,
      totalItems: count,
      totalPages: Math.ceil(count / limit),
      integrations,
    };
  };

  static agentIntegrationAdd = async (
    tenantDbName: string,
    tenantCompanyUuid: string,
    request: AgentIntegrationCreateRequest,
  ): Promise<any> => {
    const domain = AiRepository.normalizeIntegrationDomain(request?.domain);
    const agentUuid = String(request?.agentId || request?.agent_uuid || "").trim();

    if (!domain) {
      throw new HttpException(422, "Domain is required");
    }

    if (!agentUuid) {
      throw new HttpException(422, "Agent is required");
    }

    const sequelizeInstance = getSequelizeInstance(tenantDbName);
    const AiAgentIntegration = initAiAgentIntegrationModel(sequelizeInstance);
    const AiChatAgent = initAiChatAgentModel(sequelizeInstance);

    const agent = await AiChatAgent.findOne({
      where: {
        company_uuid: tenantCompanyUuid,
        agent_uuid: agentUuid,
      },
    });

    if (!agent) {
      throw new HttpException(422, "Ai agent not found");
    }

    const existing = await AiAgentIntegration.findOne({
      where: {
        company_uuid: tenantCompanyUuid,
        agent_uuid: agentUuid,
        domain,
      },
    });

    if (existing) {
      await agent.update({ integration_uuid: existing.uuid });
      return {
        ...(existing.get({ plain: true }) as Record<string, unknown>),
        _id: existing.uuid,
        id: existing.uuid,
        agentId: existing.agent_uuid,
        agentName: agent.agentName || "Unknown",
        widgetKey: agent.widgetKey || "",
      };
    }

    const integration = await AiAgentIntegration.create({
      company_uuid: tenantCompanyUuid,
      agent_uuid: agentUuid,
      domain,
      type: request?.type || "custom",
      status: "active",
    });
    await agent.update({ integration_uuid: integration.uuid });

    return {
      ...(integration.get({ plain: true }) as Record<string, unknown>),
      _id: integration.uuid,
      id: integration.uuid,
      agentId: integration.agent_uuid,
      agentName: agent.agentName || "Unknown",
      widgetKey: agent.widgetKey || "",
    };
  };

  static agentIntegrationDelete = async (
    tenantDbName: string,
    tenantCompanyUuid: string,
    request: AgentIntegrationDeleteRequest,
  ): Promise<any> => {
    const domainId = String(request?.domainId || request?.uuid || "").trim();

    if (!domainId) {
      throw new HttpException(422, "Domain id is required");
    }

    const sequelizeInstance = getSequelizeInstance(tenantDbName);
    const AiAgentIntegration = initAiAgentIntegrationModel(sequelizeInstance);

    const deleted = await AiAgentIntegration.destroy({
      where: {
        company_uuid: tenantCompanyUuid,
        uuid: domainId,
      },
    });

    if (!deleted) {
      throw new HttpException(422, "No record found with the given UUID");
    }

    return deleted;
  };

  static getAiAgentData = async (
    tenantDbName: string,
    requestedData: any,
  ): Promise<any> => {
    const sequelizeInstance = getSequelizeInstance(tenantDbName);
    try {
      // Initialize the Model with appropriate Sequelize Instance
      const AiAgent = initAiAgentModel(sequelizeInstance);

      const getAiAgentData = await AiAgent.findAll({
        attributes: [
          "uuid",
          "agent_uuid",
          "did_uuid",
          "agentName",
          "agentType",
          "status",
          "firstMessage",
        ],
        where: {
          agent_uuid: requestedData?.agent_uuid,
          company_uuid: requestedData?.company_uuid,
        },
      });

      return getAiAgentData;
    } catch (error: any) {
      throw new HttpException(422, `${error?.message}`);
    }
  };

  static updateAiAgentStatus = async (
    tenantDbName: string,
    tenantCompanyUuid: string,
    requestedData: AiAgentStatusRequest,
  ): Promise<void> => {
    try {
      const agentType = requestedData?.agentType?.toLowerCase();
      const agentId = requestedData?.agentId?.trim();
      const status = requestedData?.status?.toLowerCase();

      const sequelizeInstance = getSequelizeInstance(tenantDbName);
      const AgentModel: any =
        agentType === "voice"
          ? initAiAgentModel(sequelizeInstance)
          : initAiChatAgentModel(sequelizeInstance);

      const [affectedRows] = await AgentModel.update(
        { status },
        {
          where: {
            agent_uuid: agentId,
            company_uuid: tenantCompanyUuid,
          },
        },
      );

      if (!affectedRows) {
        throw new HttpException(422, "Ai Agent does not exist");
      }

      return;
    } catch (error: any) {
      throw new HttpException(error?.status || 422, error?.message);
    }
  };
}
