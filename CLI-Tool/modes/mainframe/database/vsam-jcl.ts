/**
 * Mainframe Database & VSAM Storage — IDCAMS JCL Templates
 * ---------------------------------------------------------
 * Generates JCL jobs for creating, populating, and querying the
 * VSAM KSDS (Key-Sequenced Data Set) on Hercules TK5 via IDCAMS.
 */

function makeJobCard(
    name: string,
    desc: string,
    user: string = "HERC01",
    password: string = "CUL8TR",
): string[] {
    const pwdPart = password ? `,PASSWORD=${password}` : "";
    const cleanName = name.trim().slice(0, 8).toUpperCase();
    return [
        `//${cleanName} JOB (ACCT),'${desc.slice(0, 20)}',`,
        `//         CLASS=A,MSGCLASS=A,USER=${user}${pwdPart}`,
    ];
}

export const VSAM_CLUSTER_NAME = "HERC01.AUDIT.HIST.KSDS";
export const VSAM_DATASET_NAME = "HERC01.AUDIT.HIST.DATA";
export const VSAM_STAGE_DATASET_NAME = "HERC01.AUDIT.HIST.STAGE";
export const VSAM_DEFAULT_VOLUME = "TSO001";

/**
 * JCL to define the VSAM KSDS Cluster using IDCAMS on volume TSO001 (UNIQUE).
 * Deletes any existing cluster with MAXCC=0 before allocation.
 */
export function buildVsamDefineClusterJcl(
    jobName: string = "AUDVSDF1",
    clusterName: string = VSAM_CLUSTER_NAME,
    volume: string = VSAM_DEFAULT_VOLUME,
    user: string = "HERC01",
    password: string = "CUL8TR",
): string {
    return [
        ...makeJobCard(jobName, "VSAM-DEF-KSDS", user, password),
        `//STEP01   EXEC PGM=IDCAMS`,
        `//SYSPRINT DD SYSOUT=*`,
        `//TSOVOL   DD UNIT=3390,VOL=SER=${volume},DISP=OLD`,
        `//SYSIN    DD *`,
        `  DELETE ${clusterName} CLUSTER PURGE FILE(TSOVOL)`,
        `  SET MAXCC = 0`,
        `  DEFINE CLUSTER (NAME(${clusterName}) -`,
        `         INDEXED -`,
        `         KEYS(28 0) -`,
        `         RECORDSIZE(160 160) -`,
        `         VOLUMES(${volume}) -`,
        `         FILE(TSOVOL) -`,
        `         UNIQUE -`,
        `         TRACKS(5 5)) -`,
        `       DATA (NAME(${clusterName}.DATA)) -`,
        `       INDEX (NAME(${clusterName}.INDEX))`,
        `/*`,
        "",
    ].join("\n");
}

/**
 * Splits 160-byte VSAM records into paired 80-byte card images so JES2
 * inline DD DATA does not truncate columns 81-160.
 */
function splitRecordsTo80ByteCards(records: string[]): string[] {
    const cards: string[] = [];
    for (const r of records) {
        const padded = r.padEnd(160, " ").slice(0, 160);
        cards.push(padded.slice(0, 80));
        cards.push(padded.slice(80, 160));
    }
    return cards;
}

/**
 * Multi-step JCL to stage 160-byte records without 80-col JES2 truncation,
 * reblock them via OS/VS COBOL (COBUCG) to LRECL=160, define the VSAM KSDS
 * cluster on TSO001, and load it with IDCAMS REPRO.
 *
 * Caller must pass `records` sorted in ascending primary key order (cols 1-28).
 */
export function buildFullVsamSyncJcl(
    jobName: string = "AUDVSSYN",
    records: string[],
    clusterName: string = VSAM_CLUSTER_NAME,
    stageDsn: string = VSAM_STAGE_DATASET_NAME,
    dataDsn: string = VSAM_DATASET_NAME,
    volume: string = VSAM_DEFAULT_VOLUME,
    user: string = "HERC01",
    password: string = "CUL8TR",
): string {
    const cards = splitRecordsTo80ByteCards(records);
    const lines: string[] = [
        ...makeJobCard(jobName, "VSAM-SYNC-KSDS", user, password),
        `//STEP1    EXEC PGM=IEFBR14`,
        `//DEL1     DD DSN=${stageDsn},DISP=(MOD,DELETE,DELETE),`,
        `//            UNIT=3390,SPACE=(TRK,1)`,
        `//DEL2     DD DSN=${dataDsn},DISP=(MOD,DELETE,DELETE),`,
        `//            UNIT=3390,SPACE=(TRK,1)`,
    ];

    if (cards.length > 0) {
        lines.push(
            `//STEP2    EXEC PGM=IEBGENER`,
            `//SYSPRINT DD SYSOUT=*`,
            `//SYSIN    DD DUMMY`,
            `//SYSUT2   DD DSN=${stageDsn},DISP=(NEW,CATLG,DELETE),`,
            `//            UNIT=3390,VOL=SER=WORK01,SPACE=(TRK,(10,5)),`,
            `//            DCB=(RECFM=FB,LRECL=80,BLKSIZE=800)`,
            `//SYSUT1   DD DATA,DLM=$$`,
            ...cards,
            `$$`,
            `//STEP3    EXEC COBUCG`,
            `//COB.SYSIN DD *`,
            `       IDENTIFICATION DIVISION.`,
            `       PROGRAM-ID. REBLK160.`,
            `       ENVIRONMENT DIVISION.`,
            `       INPUT-OUTPUT SECTION.`,
            `       FILE-CONTROL.`,
            `           SELECT IN-FILE  ASSIGN TO UT-S-IN80.`,
            `           SELECT OUT-FILE ASSIGN TO UT-S-OUT160.`,
            `       DATA DIVISION.`,
            `       FILE SECTION.`,
            `       FD  IN-FILE`,
            `           RECORDING MODE IS F`,
            `           BLOCK CONTAINS 0 RECORDS`,
            `           LABEL RECORDS ARE STANDARD`,
            `           RECORD CONTAINS 80 CHARACTERS.`,
            `       01  IN-REC               PIC X(80).`,
            `       FD  OUT-FILE`,
            `           RECORDING MODE IS F`,
            `           BLOCK CONTAINS 0 RECORDS`,
            `           LABEL RECORDS ARE STANDARD`,
            `           RECORD CONTAINS 160 CHARACTERS.`,
            `       01  OUT-REC.`,
            `           05  OUT-HALF1        PIC X(80).`,
            `           05  OUT-HALF2        PIC X(80).`,
            `       WORKING-STORAGE SECTION.`,
            `       01  WS-EOF               PIC X VALUE 'N'.`,
            `       PROCEDURE DIVISION.`,
            `       MAIN-PARA.`,
            `           OPEN INPUT IN-FILE OUTPUT OUT-FILE.`,
            `           PERFORM READ-PAIR UNTIL WS-EOF = 'Y'.`,
            `           CLOSE IN-FILE OUT-FILE.`,
            `           STOP RUN.`,
            `       READ-PAIR.`,
            `           READ IN-FILE INTO OUT-HALF1`,
            `               AT END MOVE 'Y' TO WS-EOF.`,
            `           IF WS-EOF = 'N'`,
            `               PERFORM READ-SECOND.`,
            `       READ-SECOND.`,
            `           MOVE SPACES TO OUT-HALF2.`,
            `           READ IN-FILE INTO OUT-HALF2`,
            `               AT END MOVE 'Y' TO WS-EOF.`,
            `           WRITE OUT-REC.`,
            `/*`,
            `//GO.IN80   DD DSN=${stageDsn},DISP=SHR`,
            `//GO.OUT160 DD DSN=${dataDsn},DISP=(NEW,CATLG,DELETE),`,
            `//             UNIT=3390,VOL=SER=WORK01,SPACE=(TRK,(10,5)),`,
            `//             DCB=(RECFM=FB,LRECL=160,BLKSIZE=1600)`,
        );
    }

    lines.push(
        `//STEP4    EXEC PGM=IDCAMS`,
        `//SYSPRINT DD SYSOUT=*`,
        `//TSOVOL   DD UNIT=3390,VOL=SER=${volume},DISP=OLD`,
        `//SYSIN    DD *`,
        `  DELETE ${clusterName} CLUSTER PURGE FILE(TSOVOL)`,
        `  SET MAXCC = 0`,
        `  DEFINE CLUSTER (NAME(${clusterName}) -`,
        `         INDEXED -`,
        `         KEYS(28 0) -`,
        `         RECORDSIZE(160 160) -`,
        `         VOLUMES(${volume}) -`,
        `         FILE(TSOVOL) -`,
        `         UNIQUE -`,
        `         TRACKS(5 5)) -`,
        `       DATA (NAME(${clusterName}.DATA)) -`,
        `       INDEX (NAME(${clusterName}.INDEX))`,
    );

    if (cards.length > 0) {
        lines.push(
            `  REPRO INDATASET(${dataDsn}) -`,
            `        OUTDATASET(${clusterName})`,
        );
    }

    lines.push(
        `/*`,
        `//STEP5    EXEC PGM=IEFBR14`,
        `//DEL1     DD DSN=${stageDsn},DISP=(MOD,DELETE,DELETE),`,
        `//            UNIT=3390,SPACE=(TRK,1)`,
        "",
    );

    return lines.join("\n");
}

/**
 * JCL to insert/load execution records into the VSAM KSDS using IDCAMS REPRO.
 * Uses the 80-to-160 reblocking pipeline so full 160-byte records are preserved.
 */
export function buildVsamReproJcl(
    jobName: string = "AUDVSRP1",
    records: string[],
    clusterName: string = VSAM_CLUSTER_NAME,
    user: string = "HERC01",
    password: string = "CUL8TR",
): string {
    return buildFullVsamSyncJcl(
        jobName,
        records,
        clusterName,
        VSAM_STAGE_DATASET_NAME,
        VSAM_DATASET_NAME,
        VSAM_DEFAULT_VOLUME,
        user,
        password,
    );
}

/**
 * JCL to verify the live VSAM KSDS cluster on TK5 via IDCAMS LISTCAT and PRINT.
 */
export function buildVsamVerifyJcl(
    jobName: string = "AUDVSLST",
    clusterName: string = VSAM_CLUSTER_NAME,
    user: string = "HERC01",
    password: string = "CUL8TR",
): string {
    return [
        ...makeJobCard(jobName, "VSAM-LIST-PRINT", user, password),
        `//STEP01   EXEC PGM=IDCAMS`,
        `//SYSPRINT DD SYSOUT=*`,
        `//SYSIN    DD *`,
        `  LISTCAT ENTRIES(${clusterName}) ALL`,
        `  PRINT INDATASET(${clusterName}) CHAR`,
        `/*`,
        "",
    ].join("\n");
}
