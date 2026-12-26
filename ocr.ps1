# Legge il testo di un'immagine con l'OCR integrato in Windows (tutto in locale).
# Stampa JSON, una lista per ogni scala: [[{ "t": testo, "x": sinistra, "r": destra, "y": centro verticale, "h": altezza }, ...], ...]
# Una voce per ogni riga riconosciuta dall'OCR.
param([Parameter(Mandatory)][string]$Immagine)

# L'OCR sbaglia cose diverse a grandezze diverse: si legge a più scale e chi chiama sceglie la migliore.
$scale = 1.0, 0.7, 1.4

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false

Add-Type -AssemblyName System.Runtime.WindowsRuntime
[void][Windows.Storage.StorageFile, Windows.Storage, ContentType = WindowsRuntime]
[void][Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics, ContentType = WindowsRuntime]
[void][Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]
[void][Windows.Globalization.Language, Windows.Globalization, ContentType = WindowsRuntime]

# PowerShell 5.1 non ha "await": si passa dal metodo generico AsTask.
$asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and
    $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
} | Select-Object -First 1

function Wait-Operazione($operazione, [Type]$tipo) {
    $task = $asTask.MakeGenericMethod($tipo).Invoke($null, @($operazione))
    $task.GetAwaiter().GetResult()
}

$file = Wait-Operazione ([Windows.Storage.StorageFile]::GetFileFromPathAsync($Immagine)) ([Windows.Storage.StorageFile])
$flusso = Wait-Operazione ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
try {
    $decoder = Wait-Operazione ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($flusso)) ([Windows.Graphics.Imaging.BitmapDecoder])
    $lato = [Math]::Max($decoder.PixelWidth, $decoder.PixelHeight)
    if ($lato -gt [Windows.Media.Ocr.OcrEngine]::MaxImageDimension) {
        throw "Immagine troppo grande: $lato pixel, massimo $([Windows.Media.Ocr.OcrEngine]::MaxImageDimension)."
    }
    $motore = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage((New-Object Windows.Globalization.Language 'it-IT'))
    if ($null -eq $motore) { $motore = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages() }
    if ($null -eq $motore) { throw 'Nessuna lingua OCR installata in Windows.' }

    $letture = @(foreach ($s in $scale) {
        if ($lato * $s -gt [Windows.Media.Ocr.OcrEngine]::MaxImageDimension) { continue }
        $trasforma = New-Object Windows.Graphics.Imaging.BitmapTransform
        $trasforma.ScaledWidth = [uint32]($decoder.PixelWidth * $s)
        $trasforma.ScaledHeight = [uint32]($decoder.PixelHeight * $s)
        $trasforma.InterpolationMode = 'Fant'
        $bitmap = Wait-Operazione ($decoder.GetSoftwareBitmapAsync('Bgra8', 'Premultiplied', $trasforma, 'IgnoreExifOrientation', 'DoNotColorManage')) ([Windows.Graphics.Imaging.SoftwareBitmap])
        $esito = Wait-Operazione ($motore.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])
        $righe = @(foreach ($riga in $esito.Lines) {
            $box = @($riga.Words | ForEach-Object { $_.BoundingRect })
            $alto = ($box | Measure-Object -Property Top -Minimum).Minimum
            $basso = ($box | Measure-Object -Property Bottom -Maximum).Maximum
            [pscustomobject]@{
                t = $riga.Text
                x = [Math]::Round(($box | Measure-Object -Property Left -Minimum).Minimum)
                r = [Math]::Round(($box | Measure-Object -Property Right -Maximum).Maximum)
                y = [Math]::Round(($alto + $basso) / 2, 1)
                h = [Math]::Round($basso - $alto, 1)
            }
        })
        , $righe
    })
    ConvertTo-Json -InputObject $letture -Compress -Depth 4
}
finally { $flusso.Dispose() }
