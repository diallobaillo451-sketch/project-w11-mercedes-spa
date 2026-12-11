set -x
for e in "albertpark albert_park_2018 track_albert_park_2018" "bahrain bahrain track_bahrain" "hungaroring hungaroring track_hungaroring" "imola imola_2024 track_imola_2024" "nurburgring nurburgring track_nurburgring" "shanghai shanghai track_shanghai"; do
 set -- $e
 [ -f $1.bin ] || node export_tiles.mjs /workspace/f1-game/ghp/assets/$2 $1
 [ -f $1_r.npz ] || python3 look.py $1 $3 700
 python3 genpit.py $1 $3 && python3 plotpit.py $1 $3
done
echo FIN
