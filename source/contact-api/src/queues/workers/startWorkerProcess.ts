// utils/startWorkerProcess.ts
import { spawn } from "child_process";
import path from "path";
import fs from "fs";
import secret from "../../config/secret"
export function startWorkerProcess(
    workerEntry: string,
    retryDelay = 3000
) {
    // if (secret.NODE_ENV !== "development") {
    //     return;
    // }

    const tsWorkerPath = path.resolve(
        process.cwd(),
        "src",
        `${workerEntry}.ts`
    );
    const jsWorkerPath = path.resolve(
        process.cwd(),
        "dist",
        "src",
        `${workerEntry}.js`
    );

    const isTsWorker = fs.existsSync(tsWorkerPath);
    const workerPath = isTsWorker ? tsWorkerPath : jsWorkerPath;

    if (!fs.existsSync(workerPath)) {
        throw new Error(`Worker entry not found at ${workerPath}`);
    }


    const start = () => {
        const args = isTsWorker
            ? ["-r", "ts-node/register", "-r", "tsconfig-paths/register", workerPath]
            : [workerPath];

        const worker = spawn(
            process.execPath,
            args,
            { stdio: "inherit" }
        );

        worker.on("error", (err) => {
            console.error("Worker process failed to start:", err);
        });

        worker.on("exit", (code) => {
            console.error(`Exited with code ${code}`);

            if (code !== 0) {
                setTimeout(start, retryDelay);
            }
        });
    };

    start();
}
