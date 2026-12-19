#!/bin/zsh
# Run after `muzmesh update`: put the Mac's current release on the VM, rebuild, and stop it again.
# Safe while the Mac is primary: vm-boot.sh stays off the tunnel unless a failover is active.
set -eo pipefail
I=i-03a13e6fe15ceae58; R="$HOME/orca/workspaces/openagents/seaslug"
sha=$(basename "$(readlink "$HOME/MuzMesh/stable/current")")
aws ec2 start-instances --instance-ids $I >/dev/null; aws ec2 wait instance-running --instance-ids $I
IP=$(aws ec2 describe-instances --instance-ids $I --query 'Reservations[0].Instances[0].PublicIpAddress' --output text)
S=(ssh -i "$HOME/.ssh/muzmesh_aws.pem" -o StrictHostKeyChecking=accept-new ubuntu@$IP)
for i in {1..30}; do $S true 2>/dev/null && break; sleep 5; done
git -C "$R" archive "$sha" | $S 'tar -x -C ~/muzmesh-workspace'
$S 'cp ~/muzmesh-workspace/muzmesh/cloud/vm/docker-compose.override.yml /tmp/o && cd ~/muzmesh-workspace/muzmesh/cloud/vm && docker compose build && docker compose up -d --force-recreate backend frontend edge && sleep 45 && docker compose exec -T edge wget -qO- http://backend:8000/health >/dev/null && echo "badge: $(docker compose exec -T edge wget -qO- http://127.0.0.1/muzmesh-server)"'
aws ec2 stop-instances --instance-ids $I >/dev/null
echo "VM now has $sha and is stopping"
