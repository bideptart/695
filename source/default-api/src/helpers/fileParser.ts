import fs from "fs";
import csv from "csv-parser";
import * as XLSX from "xlsx";

export function parseRateFile(filePath: string, mimeType: string): Promise<any[]> {
    return new Promise((resolve, reject) => {
        // CSV
        if (mimeType === "text/csv") {
            const rows: any[] = [];

            fs.createReadStream(filePath)
                .pipe(
                    csv({
                        mapHeaders: ({ header }) =>
                            header.trim().toLowerCase().replace(/\s+/g, "_"),
                    })
                )
                .on("data", (row) => rows.push(row))
                .on("end", () => resolve(rows))
                .on("error", reject);
        }

        // XLS / XLSX
        else if (
            mimeType === "application/vnd.ms-excel" ||
            mimeType ===
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        ) {
            try {
                const workbook = XLSX.readFile(filePath);
                const sheetName = workbook.SheetNames[0];
                const sheet = workbook.Sheets[sheetName];

                const rows = XLSX.utils.sheet_to_json(sheet, { defval: null });

                const normalized = rows.map((row: any) => {
                    const obj: any = {};
                    for (const key in row) {
                        obj[key.trim().toLowerCase().replace(/\s+/g, "_")] = row[key];
                    }
                    return obj;
                });

                resolve(normalized);
            } catch (err) {
                reject(err);
            }
        } else {
            reject(new Error("Unsupported file type"));
        }
    });
}
