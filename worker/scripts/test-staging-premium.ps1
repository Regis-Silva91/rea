# Timer Pro - teste isolado de gravação e restauração (STAGING)
# Este script usa somente o Worker de staging. Nunca aponta para produção.
$ErrorActionPreference = "Stop"
$baseUrl = "https://timer-pro-staging.regismagalhaesdasilva.workers.dev"
$writeUrl = "$baseUrl/__staging-premium-write"
$restoreUrl = "$baseUrl/__staging-premium-restore"

Write-Host ""
Write-Host "TIMER PRO - TESTE DE STAGING" -ForegroundColor Cyan
Write-Host "O teste grava um Premium fictício e tenta restaurar os dados anteriores automaticamente."
Write-Host "Nenhum dado de produção será acessado."
Write-Host ""

$secureToken = Read-Host "Cole aqui o valor de STAGING_TEST_TOKEN (ele não será exibido)" -AsSecureString
$ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secureToken)
$token = $null
$writeSucceeded = $false

try {
    $token = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr)
    if ([string]::IsNullOrWhiteSpace($token)) { throw "O token não foi informado." }

    $headers = @{ Authorization = "Bearer $token" }

    Write-Host "1/2 - Executando gravação temporária..." -ForegroundColor Yellow
    $writeResult = Invoke-RestMethod -Method Post -Uri $writeUrl -Headers $headers -TimeoutSec 30
    $writeSucceeded = $true
    Write-Host "Gravação temporária concluída." -ForegroundColor Green
    $writeResult | ConvertTo-Json -Depth 8

    Write-Host ""
    Write-Host "2/2 - Restaurando os dados anteriores..." -ForegroundColor Yellow
    $restoreResult = Invoke-RestMethod -Method Post -Uri $restoreUrl -Headers $headers -TimeoutSec 30
    Write-Host "Restauração concluída." -ForegroundColor Green
    $restoreResult | ConvertTo-Json -Depth 8
    Write-Host ""
    Write-Host "TESTE FINALIZADO: gravação e restauração responderam com sucesso." -ForegroundColor Green
}
catch {
    Write-Host ""
    Write-Host ("ERRO: " + $_.Exception.Message) -ForegroundColor Red
    if ($writeSucceeded) {
        Write-Host "A gravação foi aceita; tentando restaurar novamente..." -ForegroundColor Yellow
        try {
            $restoreResult = Invoke-RestMethod -Method Post -Uri $restoreUrl -Headers @{ Authorization = "Bearer $token" } -TimeoutSec 30
            Write-Host "Restauração concluída na segunda tentativa." -ForegroundColor Green
            $restoreResult | ConvertTo-Json -Depth 8
        }
        catch {
            Write-Host ("ATENÇÃO: não foi possível confirmar a restauração: " + $_.Exception.Message) -ForegroundColor Red
            Write-Host "Não execute novos testes até verificarmos o registro staging-test-user-001 no Firebase de testes."
        }
    }
    else {
        Write-Host "A gravação não foi confirmada; nenhuma tentativa de restauração foi feita." -ForegroundColor Yellow
    }
}
finally {
    if ($ptr -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr) }
    $token = $null
    $secureToken = $null
}

Write-Host ""
Read-Host "Pressione ENTER para fechar" | Out-Null
