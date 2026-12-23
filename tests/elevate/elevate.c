// 続きの引数をそのまま管理者権限で動かす。マニフェストで権限を求めるので、子も引き継ぐ。
#include <windows.h>

int wmain(void) {
    wchar_t *rest = GetCommandLineW();
    BOOL quoted = FALSE;
    for (; *rest && (quoted || *rest != L' '); rest++) quoted ^= *rest == L'"';
    while (*rest == L' ') rest++;
    STARTUPINFOW startup = {.cb = sizeof startup};
    PROCESS_INFORMATION process;
    if (!CreateProcessW(NULL, rest, NULL, NULL, TRUE, 0, NULL, NULL, &startup, &process)) return 1;
    WaitForSingleObject(process.hProcess, INFINITE);
    DWORD code = 1;
    GetExitCodeProcess(process.hProcess, &code);
    return code;
}
