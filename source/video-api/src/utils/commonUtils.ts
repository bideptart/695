export const sleep = (ms: number): Promise<void> => {
  return new Promise((resolve) => setTimeout(resolve, ms));
};

export const subjectHandlerMap = (subject: string) => {
  const handlerMap = {};

  return handlerMap[subject];
};
