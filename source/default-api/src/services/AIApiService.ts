export class AIApiError extends Error {
  service: string;

  constructor(
    message: string,
    public statusCode: number,
  ) {
    super(message);
    this.service = "AI";
    this.name = "AIApiError";
  }
}

export class AIApiService {
  private static removed(): never {
    throw new AIApiError("Legacy AI service flow has been removed.", 410);
  }

  public static async callAIProcess(
    _action: string,
    _postData: Record<string, any> = {},
  ): Promise<any> {
    this.removed();
  }

  public static async getCallAIProcess(_action: string): Promise<any> {
    this.removed();
  }
}
