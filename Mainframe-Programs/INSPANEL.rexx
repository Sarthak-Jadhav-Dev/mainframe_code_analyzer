/* REXX */
/*==================================================================*/
/* INSPANEL - INSPECTRA ISPF-STYLE TSO PANEL FOR HERCULES TK5       */
/* RUN FROM TSO 3270:  RX 'HERC01.EXEC(INSPANEL)'                    */
/* IPC CHANNEL: MVS WTO CONSOLE -> PC BRIDGE -> HERC01.INSP.OUT     */
/*==================================================================*/
PARSE UPPER ARG cliarg
IF STRIP(cliarg) = 'CHECK' THEN DO
   SAY 'INSPANEL SYNTAX OK'
   EXIT 0
END

CALL IMPORT FSSAPI
ADDRESS FSS

reqseq = 0
p_opt = ''
p_path1 = ''
p_path2 = ''
p_arg1 = ''
p_arg2 = ''
p_vkey = ''
outdsn = "'"USERID()".INSP.OUT'"
lastmsg = 'Ready - Choose Option 1-5 and press ENTER.'

DO FOREVER
   ADDRESS FSS
   CALL DRAW_PANEL
   ADDRESS FSS
   rkey = FSSREFRESH()
   p_opt   = STRIP(FSSFGET('OPT'))
   p_path1 = STRIP(FSSFGET('PATH1'), 'T')
   p_path2 = STRIP(FSSFGET('PATH2'), 'T')
   p_arg1  = STRIP(FSSFGET('ARG1'), 'T')
   p_arg2  = STRIP(FSSFGET('ARG2'), 'T')
   p_vkey  = STRIP(FSSFGET('VKEY'))

   IF rkey = #PFK03 THEN DO
      CALL FSSCLOSE
      EXIT 0
   END
   IF rkey = #PFK15 THEN DO
      CALL FSSCLOSE
      EXIT 0
   END

   IF rkey = #PFK12 THEN DO
      p_opt = ''
      p_path1 = ''
      p_path2 = ''
      p_arg1 = ''
      p_arg2 = ''
      p_vkey = ''
      lastmsg = 'Input fields cleared.'
      ITERATE
   END

   IF rkey = #PFK01 THEN DO
      CALL SHOW_HELP
      ITERATE
   END

   IF rkey = #PFK05 THEN DO
      CALL BROWSE_OUT
      ITERATE
   END

   IF rkey <> #ENTER THEN ITERATE

   cmdopt = TRANSLATE(STRIP(p_opt))
   IF cmdopt = 'X' THEN DO
      CALL FSSCLOSE
      EXIT 0
   END
   IF cmdopt = 'EXIT' THEN DO
      CALL FSSCLOSE
      EXIT 0
   END

   IF cmdopt = '5' THEN DO
      CALL BROWSE_OUT
      ITERATE
   END

   fullpath = STRIP(p_path1''p_path2)
   fullarg  = STRIP(p_arg1''p_arg2)

   IF cmdopt = '1' THEN DO
      IF fullpath = '' THEN fullpath = '.'
      CALL SEND_BRIDGE 'CODE', 'N', fullpath, fullarg, 60
      ITERATE
   END

   IF cmdopt = '2' THEN DO
      IF fullpath = '' THEN DO
         lastmsg = 'ERROR: Enter Assignment path in TARGET PATH.'
         CALL FSSZERRSM 'Enter TARGET PATH'
         ITERATE
      END
      IF fullarg = '' THEN DO
         CALL PROMPT_ASGN_PURPOSE
         IF purp_ok <> 1 THEN DO
            lastmsg = 'Assignment audit cancelled (purpose not entered).'
            ITERATE
         END
         fullarg = purp_text
      END
      CALL SEND_BRIDGE 'ASGN', 'N', fullpath, fullarg, 80
      ITERATE
   END

   IF cmdopt = '3' THEN DO
      CALL SEND_BRIDGE 'HIST', p_vkey, 'HISTORY', '', 20
      ITERATE
   END

   IF cmdopt = '4' THEN DO
      CALL SEND_BRIDGE 'STAT', '', 'PING', '', 15
      ITERATE
   END

   lastmsg = 'Invalid Option "'cmdopt'". Valid: 1, 2, 3, 4, 5, X.'
   CALL FSSZERRSM 'Invalid Option'
END

EXIT 0

/* ---------------------------------------------------------------- */
/* DRAW ISPF-STYLE FULL SCREEN 3270 PANEL (24x80 SAFE MARGINS)     */
/* ---------------------------------------------------------------- */
DRAW_PANEL:
   ADDRESS FSS
   CALL FSSINIT
   "RESET"

   CALL FSSTITLE 'INSPECTRA MAINFRAME PANEL (TK5 3270)', #WHITE+#PROT

   CALL FSSTEXT 'OPTION  ===>', 2, 2, , #GREEN+#PROT
   CALL FSSFIELD 'OPT', 2, 16, 10, #HI+#YELLOW+#USCORE
   CALL FSSTEXT 'USER: 'USERID()'   MODE: TK5', 2, 48, , #TURQ+#PROT

   CALL FSSTEXT LEFT(lastmsg, 74), 3, 2, , #YELLOW+#PROT

   m = '1  CODEBASE   - Audit Repo (JCL SORT/COBOL/REXX)'
   CALL FSSTEXT m, 5, 4, , #WHITE+#PROT
   m = '2  ASSIGNMENT - Evaluate PDF/DOCX vs Problem'
   CALL FSSTEXT m, 6, 4, , #WHITE+#PROT
   m = '3  HISTORY    - Query VSAM History (AUDIT.HIST.KSDS)'
   CALL FSSTEXT m, 7, 4, , #WHITE+#PROT
   m = '4  STATUS     - Ping Inspectra PC Bridge Daemon'
   CALL FSSTEXT m, 8, 4, , #WHITE+#PROT
   m = '5  VIEW LAST  - Browse 'outdsn' Last Report'
   CALL FSSTEXT m, 9, 4, , #WHITE+#PROT
   m = 'X  EXIT       - Terminate Panel Session'
   CALL FSSTEXT m, 10, 4, , #WHITE+#PROT

   m = '--- PARAMETERS (PC paths/prompts preserved) ---'
   CALL FSSTEXT m, 12, 2, , #TURQ+#PROT

   CALL FSSTEXT 'TARGET PATH (1) =>', 13, 2, , #GREEN+#PROT
   CALL FSSFIELD 'PATH1', 13, 22, 55, #HI+#YELLOW+#USCORE

   CALL FSSTEXT 'TARGET PATH (2) =>', 14, 2, , #GREEN+#PROT
   CALL FSSFIELD 'PATH2', 14, 22, 55, #HI+#YELLOW+#USCORE

   CALL FSSTEXT 'PURPOSE/SCOPE 1 =>', 15, 2, , #GREEN+#PROT
   CALL FSSFIELD 'ARG1', 15, 22, 55, #HI+#YELLOW+#USCORE

   CALL FSSTEXT 'PURPOSE/SCOPE 2 =>', 16, 2, , #GREEN+#PROT
   CALL FSSFIELD 'ARG2', 16, 22, 55, #HI+#YELLOW+#USCORE

   CALL FSSTEXT 'VSAM KEY        =>', 17, 2, , #GREEN+#PROT
   CALL FSSFIELD 'VKEY', 17, 22, 30, #HI+#YELLOW+#USCORE

   m = 'IPC: TSO WTO Console -> inspectra bridge -> 'outdsn
   CALL FSSTEXT m, 19, 2, , #BLUE+#PROT
   m = 'TIP: Start "inspectra bridge" on PC before Opt 1-4.'
   CALL FSSTEXT m, 20, 2, , #BLUE+#PROT
   m = 'ENTER=Run  PF1=Help  PF3=Exit  PF5=View  PF12=Clear'
   CALL FSSTEXT m, 22, 2, , #TURQ+#PROT

   CALL FSSFSET 'OPT', p_opt
   CALL FSSFSET 'PATH1', p_path1
   CALL FSSFSET 'PATH2', p_path2
   CALL FSSFSET 'ARG1', p_arg1
   CALL FSSFSET 'ARG2', p_arg2
   CALL FSSFSET 'VKEY', p_vkey
   CALL FSSCURSOR 'OPT'
RETURN

/* ---------------------------------------------------------------- */
/* EMIT HEX-ENCODED REQUEST VIA MVS WTO & WAIT FOR BRIDGE DATASET   */
/* ---------------------------------------------------------------- */
SEND_BRIDGE:
   PARSE ARG bcmd, bextra, bpath, barg, maxpolls

   reqseq = reqseq + 1
   reqid = 'R'RIGHT(TIME('S'), 5, '0')''RIGHT(reqseq, 2, '0')
   rawpay = bpath''D2C(10)''barg
   hexpay = C2X(rawpay)
   csize = 48
   plen = LENGTH(hexpay)
   IF plen = 0 THEN nch = 1
   ELSE nch = (plen + csize - 1) % csize

   extraClean = TRANSLATE(STRIP(bextra), '_', ':')
   CALL WTO 'INSPREQ:'reqid':START:'bcmd':'extraClean':'nch
   IF plen = 0 THEN DO
      CALL WTO 'INSPREQ:'reqid':D:1:0A'
   END
   ELSE DO
      DO ci = 1 TO nch
         pos1 = (ci - 1) * csize + 1
         chunk = SUBSTR(hexpay, pos1, csize)
         CALL WTO 'INSPREQ:'reqid':D:'ci':'chunk
      END
   END
   CALL WTO 'INSPREQ:'reqid':END:'nch

   got = 0
   DO p = 1 TO maxpolls
      CALL WAIT 1500
      fh = OPEN(outdsn, 'RT')
      IF fh >= 0 THEN DO
         line1 = READ(fh)
         CALL CLOSE fh
         IF ABBREV(line1, 'INSPDONE:'reqid':') THEN DO
            got = 1
            LEAVE
         END
      END
   END

   IF got = 1 THEN DO
      CALL WAIT 300
      CALL BROWSE_OUT
      lastmsg = 'Completed 'bcmd' ('reqid') - viewed 'outdsn
   END
   ELSE DO
      lastmsg = 'Timeout 'reqid': Start "inspectra bridge" on PC.'
   END
RETURN

/* ---------------------------------------------------------------- */
/* READ HERC01.INSP.OUT & DISPLAY IN SCROLLABLE FMTLIST BROWSER     */
/* ---------------------------------------------------------------- */
BROWSE_OUT:
   DROP BUFFER.
   BUFFER. = ''
   BUFFER.0 = 0
   fh = OPEN(outdsn, 'RT')
   IF fh < 0 THEN DO
      lastmsg = 'Output dataset 'outdsn' not found yet.'
      CALL FSSZERRSM 'No Output Yet'
      RETURN
   END
   cnt = 0
   DO UNTIL EOF(fh)
      ln = READ(fh)
      IF ln = '' & EOF(fh) THEN LEAVE
      cnt = cnt + 1
      BUFFER.cnt = LEFT(ln, 79)
   END
   CALL CLOSE fh
   IF cnt = 0 THEN DO
      cnt = 1
      BUFFER.1 = '(Output dataset is empty)'
   END
   BUFFER.0 = cnt

   _screen.TopRow = 1
   _screen.footer = 'PF7=Up  PF8=Down  PF10/11=Left/Right  PF3=Back'
   _screen.message = 1
   h1 = LEFT('INSPECTRA REPORT ('outdsn') - 'cnt' LINES', 72)
   CALL FMTLIST 0, '', h1, COPIES('-', 72), 'INSP'
   lastmsg = 'Returned from output viewer ('cnt' lines).'
RETURN

/* ---------------------------------------------------------------- */
/* HELP SCREEN                                                      */
/* ---------------------------------------------------------------- */
SHOW_HELP:
   ADDRESS FSS
   CALL FSSINIT
   "RESET"
   CALL FSSTITLE 'INSPECTRA TSO PANEL HELP', #WHITE+#PROT
   m = '1 CODEBASE  : Enter PC repo path in TARGET PATH.'
   CALL FSSTEXT m, 4, 2, , #GREEN+#PROT
   m = '  Optional  : SCOPE/PROBLEM subfolder inside repo.'
   CALL FSSTEXT m, 5, 2, , #WHITE+#PROT
   m = '2 ASSIGNMENT: Enter local PDF/DOCX file path.'
   CALL FSSTEXT m, 7, 2, , #GREEN+#PROT
   m = '  Optional  : SCOPE/PROBLEM for assignment prompt.'
   CALL FSSTEXT m, 8, 2, , #WHITE+#PROT
   m = '3 HISTORY   : Query VSAM DB (optional VSAM KEY).'
   CALL FSSTEXT m, 10, 2, , #GREEN+#PROT
   m = '4 STATUS    : Verify live PC bridge & TK5 telemetry.'
   CALL FSSTEXT m, 12, 2, , #GREEN+#PROT
   m = '5 VIEW LAST : Re-open last report saved in 'outdsn'.'
   CALL FSSTEXT m, 14, 2, , #GREEN+#PROT
   m = 'Press ENTER or PF3 to return to panel.'
   CALL FSSTEXT m, 20, 2, , #YELLOW+#PROT
   CALL FSSREFRESH()
   lastmsg = 'Help viewed.'
RETURN

/* ---------------------------------------------------------------- */
/* SUB-PANEL: ASSIGNMENT PURPOSE / PROBLEM STATEMENT (OPTION 2)     */
/* ---------------------------------------------------------------- */
PROMPT_ASGN_PURPOSE:
   purp_ok = 0
   purp_text = ''
   ap1 = ''
   ap2 = ''
   ap3 = ''
   ap4 = ''
   apmsg = 'Describe the assignment requirements / purpose (min 10 chars).'

   DO FOREVER
      ADDRESS FSS
      CALL FSSINIT
      "RESET"

      CALL FSSTITLE 'INSPECTRA - ASSIGNMENT PURPOSE (OPTION 2)', #WHITE+#PROT

      m = 'TARGET FILE: 'LEFT(fullpath, 62)
      CALL FSSTEXT m, 3, 2, , #TURQ+#PROT
      CALL FSSTEXT LEFT(apmsg, 74), 5, 2, , #YELLOW+#PROT

      m = 'Describe what the assignment program should do:'
      CALL FSSTEXT m, 7, 2, , #WHITE+#PROT

      CALL FSSTEXT 'PURPOSE (1) =>', 9, 2, , #GREEN+#PROT
      CALL FSSFIELD 'AP1', 9, 18, 60, #HI+#YELLOW+#USCORE

      CALL FSSTEXT 'PURPOSE (2) =>', 10, 2, , #GREEN+#PROT
      CALL FSSFIELD 'AP2', 10, 18, 60, #HI+#YELLOW+#USCORE

      CALL FSSTEXT 'PURPOSE (3) =>', 11, 2, , #GREEN+#PROT
      CALL FSSFIELD 'AP3', 11, 18, 60, #HI+#YELLOW+#USCORE

      CALL FSSTEXT 'PURPOSE (4) =>', 12, 2, , #GREEN+#PROT
      CALL FSSFIELD 'AP4', 12, 18, 60, #HI+#YELLOW+#USCORE

      m = 'TIP: Detailed purpose gives accurate AI match score & grade.'
      CALL FSSTEXT m, 15, 2, , #BLUE+#PROT
      m = 'ENTER=Submit Assignment Audit   PF3=Back   PF12=Clear'
      CALL FSSTEXT m, 22, 2, , #TURQ+#PROT

      CALL FSSFSET 'AP1', ap1
      CALL FSSFSET 'AP2', ap2
      CALL FSSFSET 'AP3', ap3
      CALL FSSFSET 'AP4', ap4
      CALL FSSCURSOR 'AP1'

      ADDRESS FSS
      ak = FSSREFRESH()
      ap1 = STRIP(FSSFGET('AP1'), 'T')
      ap2 = STRIP(FSSFGET('AP2'), 'T')
      ap3 = STRIP(FSSFGET('AP3'), 'T')
      ap4 = STRIP(FSSFGET('AP4'), 'T')

      IF ak = #PFK03 THEN RETURN
      IF ak = #PFK15 THEN RETURN
      IF ak = #PFK12 THEN DO
         ap1 = ''
         ap2 = ''
         ap3 = ''
         ap4 = ''
         apmsg = 'Purpose fields cleared.'
         ITERATE
      END
      IF ak <> #ENTER THEN ITERATE

      combined = STRIP(ap1' 'ap2' 'ap3' 'ap4)
      IF LENGTH(combined) < 10 THEN DO
         apmsg = 'ERROR: Enter at least 10 chars describing the assignment.'
         CALL FSSZERRSM 'Min 10 chars'
         ITERATE
      END

      purp_text = combined
      purp_ok = 1
      RETURN
   END
RETURN
