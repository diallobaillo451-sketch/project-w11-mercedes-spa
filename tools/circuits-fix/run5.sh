for e in "barcelona track_barcelona" "magnycours track_magnycours" "montreal track_montreal" "interlagos track_interlagos" "monza track_monza"; do set -- $e
 [ -f $1_r.npz ] || python3 look.py $1 $2 700
 echo "== $1"; python3 genpit.py $1 $2 2>&1 | tail -7; python3 plotpit.py $1 $2 > /dev/null
done; echo FIN5
